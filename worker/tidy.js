/**
 * Keeps the collection within its limits, lets a prompt that was added or changed bring in posts that were seen
 * earlier, and looks after what the last version left behind.
 */
import { NOTE, readNewestFirst, readNote } from '../lib/collection/database.js';
import { MAXIMUM_COLLECTED, MAXIMUM_UNCOLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { tendOlderData } from '../lib/collection/older-data.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { BAND, bestBands, judgeCollection, PLACE, placeOf } from '../lib/matching/matching.js';
import { MESSAGE, UNDO_SECONDS } from '../lib/messages.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/matching/matching.js').Judged} Judged */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */

/**
 * What tidying has to know about a post. The posts themselves are let go again, portion by portion.
 * @typedef {Pick<Post, 'row'|'at'|'collected'|'favourite'|'kept'> & { place: string, matchesNothing: boolean }} PlacedPost
 */

const DAY = 24 * 60 * 60 * 1000;
/** Tidying is due again after this time, and so long after a change it can be taken back without losing a possible match. */
const HALF_A_DAY = DAY / 2;
/** Tidying reads the whole collection, so a full one is tidied once for this many new posts. */
const MANY = 200;
/** Milliseconds between a change of settings and tidying: the panel shows the change first and would have to wait for it. */
const AFTER_A_CHANGE = 1000;
/** Milliseconds after which the person can no longer take a removal back. */
const AFTER_A_REMOVAL = (UNDO_SECONDS + 2) * 1000;

/** @param {number|undefined} time   a note, 0 or undefined = never */
const isDue = (time) => Boolean(time) && Number(time) <= Date.now();

/**
 * Where posts are listed now, and which of them nothing speaks for: no collecting prompt may match them, also none that
 * is switched off, and nobody was asked about them. Without its answer such a post would be asked about again.
 * @param {Post[]} posts
 * @param {VectorTable} table   takes their vectors
 * @param {ReadPrompt[]} collecting
 * @param {import('../lib/settings/settings.js').Settings['strictness']} strictness
 * @returns {PlacedPost[]}
 */
export function placePosts(posts, table, collecting, strictness) {
  posts.forEach(({ vector }, i) => (vector ? table.set(i, vector) : table.clear(i)));
  const judged = judgeCollection(posts, table, collecting);
  const positions = [...posts.keys()];
  const bestOf = (/** @type {ReadPrompt[]} */ prompts) => bestBands(prompts.map(({ fingerprint }) => /** @type {Judged} */ (judged.get(fingerprint)).bands[strictness]), positions);
  const active = collecting.filter(({ enabled }) => enabled);
  const [best, bestOfAll] = [bestOf(active), bestOf(collecting)];
  return posts.map((post, i) => {
    const { row, at, collected, favourite, kept, vector, answers } = post;
    const wasAsked = collecting.some(({ fingerprint }) => answers[fingerprint]);
    return { row, at, collected, favourite, kept, place: placeOf(post, vector !== null, best[i], active.length > 0), matchesNothing: vector !== null && bestOfAll[i] === BAND.NONE && !wasAsked };
  });
}

/**
 * What tidying does to a collection. Pure.
 * @param {PlacedPost[]} posts
 * @param {number} now
 * @param {object} [options]
 * @param {number} [options.restored]   when possible matches were last brought back from a file
 * @param {boolean} [options.forgets]   what matches nothing goes now, and not only after its two weeks
 * @returns {{ collect: PlacedPost[], drop: PlacedPost[] }}
 */
export function planTidying(posts, now, { restored = 0, forgets = false } = {}) {
  /** @type {PlacedPost[][]} */
  const [collect, drop, earlier, listed] = [[], [], [], []];
  let collected = 0;
  let uncollected = 0;
  for (const post of posts.toSorted((a, b) => b.at - a.at || b.row - a.row)) {
    if (!post.collected && post.place !== PLACE.LIST) {
      const isOld = now - Math.max(post.at, restored) > UNCOLLECTED_DAYS * DAY;
      if (isOld || (forgets && post.matchesNothing) || ++uncollected > MAXIMUM_UNCOLLECTED) drop.push(post);
      continue;
    }
    collected++;
    if (!post.collected) collect.push(post);
    if (!post.favourite && !post.kept) (post.place === PLACE.EARLIER ? earlier : listed).push(post);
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
    const [forgetting, restored] = await Promise.all([readNote(app.database, NOTE.FORGETTING), readNote(app.database, NOTE.RESTORED)]);
    const isForgetting = isDue(forgetting);
    const table = await VectorTable.create(app.environment.openFile);
    /** @type {PlacedPost[]} */
    const posts = [];
    for await (const portion of readNewestFirst(app.database)) posts.push(...placePosts(portion, table, collecting, settings.strictness));
    const { collect, drop } = planTidying(posts, Date.now(), { restored, forgets: isForgetting && !settings.rememberSkipped });
    const removed = await app.collection.drop(drop);
    const collected = await app.collection.change(collect.map(({ row }) => row), () => ({ collected: true }));
    // Asked for again in the meantime, it is done again.
    if (isForgetting) await app.collection.changeNote(NOTE.FORGETTING, (from) => (from === forgetting ? 0 : from));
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

  /**
   * What should have gone already, but could not without the model, does not wait again. Every wish is a new time: a run
   * that is under way has not seen all posts of this one.
   * @param {number} from
   */
  const forgetFrom = (from) => app.collection.changeNote(NOTE.FORGETTING, (planned) => (isDue(planned) ? Date.now() : from));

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
    /** At a start, twice a day at most, unless posts are to be deleted by now. */
    async whenDue() {
      const [tidied, forgetting] = await Promise.all([readNote(app.database, NOTE.TIDIED), readNote(app.database, NOTE.FORGETTING)]);
      const isLongAgo = Date.now() - (tidied ?? 0) > HALF_A_DAY;
      if (isLongAgo) await tendOlder();
      if (isLongAgo || isDue(forgetting)) await run();
    },
    /** After posts were stored. @param {number} count */
    async whenFull(count) {
      stored += count;
      if (stored >= MANY && (await app.collection.count()) > MAXIMUM_COLLECTED) await run();
    },
    /** The person no longer wants posts remembered that match nothing. */
    async forgetSkipped() {
      await forgetFrom(Date.now());
      await run();
    },
    /** What may have matched before a change matches nothing now. Somebody who tries out another wording may go back to the old one, so it goes later. */
    forgetLater: () => forgetFrom(Date.now() + HALF_A_DAY),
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
