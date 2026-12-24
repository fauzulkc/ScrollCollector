/** The backup: every fact about the posts, and the prompts. lib/export/restore.js reads it. Pure. */
import { promptName } from '../../panel/format.js';
import { BAND, strengthLabel } from '../matching/matching.js';

/** @typedef {import('./entry.js').Entry} Entry */

export const FORMAT = 'scrollcollector';
export const VERSION = 1;

/**
 * @param {Entry[]} entries
 * @param {{ prompts: import('../settings/settings.js').Prompt[], at: number }} how   `prompts`: all of the person's
 * @returns {Generator<string>} the file in pieces, one post on each line
 */
export function* toJson(entries, { prompts, at }) {
  const everythingElse = JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date(at).toISOString(), prompts, posts: [] });
  yield everythingElse.slice(0, -']}'.length);
  for (const [i, entry] of entries.entries()) yield `${i ? ',' : ''}\n${JSON.stringify(factsOf(entry))}`;
  yield '\n]}\n';
}

/** The matches are for whoever reads the file; restoring it computes them again. @param {Entry} entry */
function factsOf({ post: { isRead, ...facts }, matches }) {
  const inBand = (/** @type {number} */ wanted) => matches.filter(({ band }) => band === wanted).map(({ prompt, strength, by }) => ({ prompt: promptName(prompt), strength: Number(strengthLabel(strength)), by }));
  return { ...facts, matches: inBand(BAND.MATCH), possibleMatches: inBand(BAND.POSSIBLE) };
}
