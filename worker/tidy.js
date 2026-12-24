/**
 * Keeps the collection within its limits, lets a prompt that was added or changed bring in posts that were seen
 * earlier, and looks after what the last version left behind.
 */
import { NOTE, readAllPosts, readNote } from '../lib/collection/database.js';
import { MAXIMUM_COLLECTED, MAXIMUM_UNCOLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { tendOlderData } from '../lib/collection/older-data.js';
import { bestBand, PLACE, placeOf } from '../lib/matching/matching.js';
import { MESSAGE, UNDO_SECONDS } from '../lib/messages.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */
/** @typedef {import('../lib/settings/settings.js').Settings} Settings */

const DAY = 24 * 60 * 60 * 1000;
const EVERY = DAY / 2;
/** Tidying reads the whole collection, so a full one is tidied once for this many new posts. */
const MANY = 200;
/** Milliseconds between a change of settings and tidying: the panel shows the change first and would have to wait for it. */
const AFTER_A_CHANGE = 1000;
/** Milliseconds after which the person can no longer take a removal back. */
const AFTER_A_REMOVAL = (UNDO_SECONDS + 2) * 1000;

/** @param {Post} post @param {ReadPrompt[]} collecting @param {Settings} settings */
const placeIn = (post, collecting, settings) => placeOf(post, post.vector !== null, bestBand(post, collecting, settings.strictness), collecting.length > 0);

/**
 * What tidying does to a collection. Pure.
 * @param {Post[]} posts
 * @param {ReadPrompt[]} collecting
 * @param {Settings} settings
 * @param {number} now
 * @param {number} [restored]   when possible matches were last brought back from a file
 * @returns {{ collect: Post[], drop: Post[] }}
 */
export function planTidying(posts, collecting, settings, now, restored = 0) {
  /** @type {Post[][]} */
  const [collect, drop, earlier, listed] = [[], [], [], []];
  let collected = 0;
  let uncollected = 0;
  for (const post of posts.toSorted((a, b) => b.at - a.at || b.row - a.row)) {
    const place = placeIn(post, collecting, settings);
    if (!post.collected && place !== PLACE.LIST) {
      if (now - Math.max(post.at, restored) > UNCOLLECTED_DAYS * DAY || ++uncollected > MAXIMUM_UNCOLLECTED) drop.push(post);
      continue;
    }
    collected++;
    if (!post.collected) collect.push(post);
    if (!post.favourite && !post.kept) (place === PLACE.EARLIER ? earlier : listed).push(post);
  }
  const excess = collected - MAXIMUM_COLLECTED;
  // Both lists are newest first, so the ones to go are at the end.
  if (excess > 0) drop.push(...[...listed, ...earlier].slice(-excess));
  return { collect, drop };
}

/** @param {import('./app.js').App} app */
export function createTidy(app) {
  let last = Promise.resolve();
  /** The run that has not started yet. @type {Promise<void>|undefined} */
  let next;
  /** The run after a change, before its time. @type {Promise<void>|undefined} */
  let soon;
  /** The look at the old list after a removal, before its time. @type {Promise<void>|undefined} */
  let afterwards;
  let stored = 0;

  /** The list of the last version. When that fails, the next tidying tries again. */
  async function tendOlder() {
    try {
      const rows = await tendOlderData({ storage: app.environment.browser.storage.local, collection: app.collection });
      if (!rows.length) return;
      app.tell({ type: MESSAGE.CHANGED, rows });
      app.inBackground(app.collector.readUnread());
    } catch (error) {
      console.error('[ScrollCollector]', error);
    }
  }

  async function tidy() {
    stored = 0;
    const { settings } = app;
    const prompts = await app.prompts.readAll(settings).catch(() => null);
    if (!prompts) return; // without the model nobody can say what matches
    const collecting = prompts.filter((prompt) => prompt.collects);
    const [asked, restored] = await Promise.all([readNote(app.database, NOTE.FORGETTING), readNote(app.database, NOTE.RESTORED)]);
    const posts = await readAllPosts(app.database);
    const { collect, drop } = planTidying(posts, collecting.filter(({ enabled }) => enabled), settings, Date.now(), restored);
    // A possible match of a prompt that is switched off is one all the same.
    if (asked && !settings.rememberSkipped) drop.push(...posts.filter((post) => !post.collected && post.vector && placeIn(post, collecting, settings) === PLACE.NOWHERE));
    const removed = await app.collection.drop(drop);
    const collected = await app.collection.change(collect.map(({ row }) => row), () => ({ collected: true }));
    // Asked again in the meantime, it is done again.
    if (asked && (await readNote(app.database, NOTE.FORGETTING)) === asked) await app.collection.setNote(NOTE.FORGETTING, 0);
    await app.collection.setNote(NOTE.TIDIED, Date.now());
    if (collected.length || removed.length) app.tell({ type: MESSAGE.CHANGED, rows: collected, removed });
  }

  /** What has changed while one run is under way needs another one, but only one. */
  function run() {
    next ??= last.then(() => {
      next = undefined;
      return tidy();
    });
    last = next.catch(() => {});
    return next;
  }

  return {
    run,
    /** One run for everything that changes within a moment. */
    afterChange() {
      soon ??= app.environment.pause(AFTER_A_CHANGE).then(() => {
        soon = undefined;
        return run();
      });
      return soon;
    },
    /** At a start, twice a day at most, unless something the person wants deleted could not be deleted. */
    async whenDue() {
      const [tidied, isForgetting] = await Promise.all([readNote(app.database, NOTE.TIDIED), readNote(app.database, NOTE.FORGETTING)]);
      const isLongAgo = Date.now() - (tidied ?? 0) > EVERY;
      if (isLongAgo) await tendOlder();
      if (isLongAgo || isForgetting) await run();
    },
    /** After posts were stored. @param {number} count */
    async whenFull(count) {
      stored += count;
      if (stored >= MANY && (await app.collection.count()) > MAXIMUM_COLLECTED) await run();
    },
    /** The person no longer wants posts remembered that match nothing. */
    async forgetSkipped() {
      await app.collection.setNote(NOTE.FORGETTING, Date.now());
      await run();
    },
    /** What was removed leaves the list of the last version too. */
    afterRemoval() {
      afterwards ??= app.environment.pause(AFTER_A_REMOVAL).then(() => {
        afterwards = undefined;
        return tendOlder();
      });
      return afterwards;
    }
  };
}
