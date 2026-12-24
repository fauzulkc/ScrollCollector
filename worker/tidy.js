/**
 * Keeps the collection within its limits, and lets a prompt that was added or changed bring in posts that were
 * seen earlier.
 */
import { NOTE, readAllPosts, readNote } from '../lib/collection/database.js';
import { bestBand, collectingPrompts, PLACE, placeOf } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */

/** Most posts in the collection. When it is full, the oldest ones that no prompt matches any more go first, then the oldest. */
export const MAXIMUM_COLLECTED = 10_000;
/** Possible matches, and posts remembered for a new prompt: the newest of them, for a while. */
export const MAXIMUM_UNCOLLECTED = 2_000;
export const UNCOLLECTED_DAYS = 14;

const DAY = 24 * 60 * 60 * 1000;
const EVERY = DAY / 2;

/**
 * What tidying does to a collection. Pure.
 * @param {Post[]} posts   oldest first
 * @param {import('../lib/matching/matching.js').ReadPrompt[]} collecting
 * @param {import('../lib/settings/settings.js').Settings} settings
 * @param {number} now
 * @returns {{ collect: number[], drop: number[] }} rows
 */
export function planTidying(posts, collecting, settings, now) {
  /** @type {number[][]} */
  const [collect, drop, earlier, listed] = [[], [], [], []];
  let uncollected = 0;
  for (const post of [...posts].reverse()) {
    const place = placeOf(post, post.vector !== null, bestBand(post, collecting, settings.strictness), collecting.length > 0);
    if (post.collected || place === PLACE.LIST) {
      if (!post.collected) collect.push(post.row);
      if (!post.favourite && !post.kept) (place === PLACE.EARLIER ? earlier : listed).push(post.row);
      continue;
    }
    const isUseful = place === PLACE.POSSIBLE || settings.rememberSkipped || collecting.length === 0;
    if (!isUseful || now - post.at > UNCOLLECTED_DAYS * DAY || ++uncollected > MAXIMUM_UNCOLLECTED) drop.push(post.row);
  }
  const excess = posts.length - drop.length - uncollected - MAXIMUM_COLLECTED;
  // Both lists are newest first, so the ones to go are at the end.
  if (excess > 0) drop.push(...[...listed, ...earlier].slice(-excess));
  return { collect, drop };
}

/** @param {import('./app.js').App} app */
export function createTidy(app) {
  /** @type {Promise<void>|undefined} */
  let running;

  async function tidy() {
    const wanted = collectingPrompts(app.settings).length;
    const prompts = (await app.prompts.read().catch(() => [])).filter((prompt) => prompt.collects);
    if (prompts.length !== wanted) return; // without the model nobody can say what matches: change nothing
    const { collect, drop } = planTidying(await readAllPosts(app.database), prompts, app.settings, Date.now());
    if (collect.length) await app.collection.change(collect, () => ({ collected: true }));
    if (drop.length) await app.collection.drop(drop);
    await app.collection.setNote(NOTE.TIDIED, Date.now());
    if (collect.length || drop.length) app.tell({ type: MESSAGE.CHANGED, rows: collect, removed: drop });
  }

  const run = () => {
    running ??= tidy().finally(() => {
      running = undefined;
    });
    return running;
  };

  return {
    run,
    /** At a start, twice a day at most. */
    async whenDue() {
      if (Date.now() - ((await readNote(app.database, NOTE.TIDIED)) ?? 0) > EVERY) await run();
    },
    /** After posts were stored. */
    async whenFull() {
      if ((await app.collection.count()) > MAXIMUM_COLLECTED + MAXIMUM_UNCOLLECTED) await run();
    }
  };
}
