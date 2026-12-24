/**
 * Keeps the collection within its limits, and lets a prompt that was added or changed bring in posts that were
 * seen earlier.
 */
import { NOTE, readAllPosts, readNote } from '../lib/collection/database.js';
import { MAXIMUM_COLLECTED, MAXIMUM_UNCOLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { bestBand, PLACE, placeOf } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */
/** @typedef {import('../lib/settings/settings.js').Settings} Settings */

const DAY = 24 * 60 * 60 * 1000;
const EVERY = DAY / 2;
/** Tidying reads the whole collection, so a full one is tidied once for this many new posts. */
const MANY = 200;
/** Milliseconds between a change of settings and tidying: the panel shows the change first and would have to wait for it. */
const AFTER_A_CHANGE = 1000;

/** @param {Post} post @param {ReadPrompt[]} collecting @param {Settings} settings */
const placeIn = (post, collecting, settings) => placeOf(post, post.vector !== null, bestBand(post, collecting, settings.strictness), collecting.length > 0);

/**
 * What tidying does to a collection. Pure.
 * @param {Post[]} posts
 * @param {ReadPrompt[]} collecting
 * @param {Settings} settings
 * @param {number} now
 * @returns {{ collect: number[], drop: number[] }} rows
 */
export function planTidying(posts, collecting, settings, now) {
  /** @type {number[][]} */
  const [collect, drop, earlier, listed] = [[], [], [], []];
  let collected = 0;
  let uncollected = 0;
  for (const post of posts.toSorted((a, b) => b.at - a.at || b.row - a.row)) {
    const place = placeIn(post, collecting, settings);
    if (!post.collected && place !== PLACE.LIST) {
      if (now - post.at > UNCOLLECTED_DAYS * DAY || ++uncollected > MAXIMUM_UNCOLLECTED) drop.push(post.row);
      continue;
    }
    collected++;
    if (!post.collected) collect.push(post.row);
    if (!post.favourite && !post.kept) (place === PLACE.EARLIER ? earlier : listed).push(post.row);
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
  let stored = 0;

  /** Everything a decision needs, or nothing without the model: then nobody can say what matches. */
  async function read() {
    const { settings } = app;
    const prompts = await app.prompts.read(settings).catch(() => null);
    return prompts && { settings, collecting: prompts.filter((prompt) => prompt.collects), posts: await readAllPosts(app.database) };
  }

  async function tidy() {
    stored = 0;
    const facts = await read();
    if (!facts) return;
    const { collect, drop } = planTidying(facts.posts, facts.collecting, facts.settings, Date.now());
    if (collect.length) await app.collection.change(collect, () => ({ collected: true }));
    const removed = await app.collection.drop(drop);
    await app.collection.setNote(NOTE.TIDIED, Date.now());
    if (collect.length || removed.length) app.tell({ type: MESSAGE.CHANGED, rows: collect, removed });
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
    /** At a start, twice a day at most. */
    async whenDue() {
      if (Date.now() - ((await readNote(app.database, NOTE.TIDIED)) ?? 0) > EVERY) await run();
    },
    /** After posts were stored. @param {number} count */
    async whenFull(count) {
      stored += count;
      if (stored >= MANY && (await app.collection.count()) > MAXIMUM_COLLECTED) await run();
    },
    /** The person no longer wants posts remembered that match nothing. */
    async forgetSkipped() {
      const facts = await read();
      if (!facts) return;
      const skipped = facts.posts.filter((post) => !post.collected && post.vector && placeIn(post, facts.collecting, facts.settings) === PLACE.NOWHERE);
      app.tell({ type: MESSAGE.CHANGED, removed: await app.collection.drop(skipped.map(({ row }) => row)) });
    }
  };
}
