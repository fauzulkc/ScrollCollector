/**
 * The one place that decides what a post means to the person: how strongly it matches each prompt, and whether it
 * is shown. Pure functions over facts and settings, shared by the worker, the panel and the evaluation. Nothing
 * here is ever stored: change a prompt and the answers change with it.
 */
import { CALIBRATION } from './calibration.js';
import { similarity, SIMILARITY_UNIT } from '../engine/vectors.js';
import { foldText, hashText } from '../text.js';

/** @typedef {import('../settings/settings.js').Settings} Settings */
/** @typedef {import('../settings/settings.js').Prompt} Prompt */
/** @typedef {import('../collection/database.js').Post} Post */

/**
 * A prompt with what the model read from it.
 * @typedef {Prompt & { fingerprint: string, vector: Int8Array, familiar: boolean }} ReadPrompt
 */

/** What a post is to a prompt; a higher band is a better one. @type {Readonly<Record<'NONE'|'POSSIBLE'|'MATCH', number>>} */
export const BAND = Object.freeze({ NONE: 0, POSSIBLE: 1, MATCH: 2 });

/**
 * From which strength on a post is a match (shown under the prompt) and a possible match (offered separately, and
 * the only posts a second opinion is asked about). eval/matching/fit-lines.mjs prints what each line gives.
 */
export const LINES = Object.freeze({
  fewer: Object.freeze({ match: 0.65, possible: 0.35 }),
  balanced: Object.freeze({ match: 0.5, possible: 0.25 }),
  more: Object.freeze({ match: 0.35, possible: 0.15 })
});

/** A second opinion this close to one half is "not sure": the post stays a possible match. */
export const UNSURE_MARGIN = 0.15;

/**
 * Names a prompt by its text: the same text always has the same vector and the same second opinions, whatever the
 * prompt is called, and going back to an earlier wording finds its answers again.
 * @param {string} text
 */
export function fingerprint(text) {
  return hashText(foldText(text));
}

/** @param {number} cosine @returns {number} 0..1; 0.5 is the match line of the balanced setting */
export function strengthOf(cosine) {
  return 1 / (1 + Math.exp(-(CALIBRATION.slope * cosine + CALIBRATION.intercept)));
}

/** The number shown beside a prompt: 0 to 100, without a percent sign (docs/DESIGN.md D-3). @param {number} strength */
export const strengthLabel = (strength) => String(Math.round(strength * 100));

/** What a second opinion says. @param {import('../collection/database.js').Answer} answer */
function bandOfAnswer({ probability }) {
  if (Math.abs(probability - 0.5) < UNSURE_MARGIN) return BAND.POSSIBLE;
  return probability > 0.5 ? BAND.MATCH : BAND.NONE;
}

/**
 * What the model says.
 * @param {Pick<Post, 'familiar'>} post
 * @param {Pick<ReadPrompt, 'familiar'>} prompt
 * @param {number} strength
 * @param {{ match: number, possible: number }} lines
 */
function bandOfModel(post, prompt, strength, lines) {
  if (strength < lines.possible) return BAND.NONE;
  // In a language the model does not read well, "alike" often only means "the same language".
  return strength >= lines.match && post.familiar && prompt.familiar ? BAND.MATCH : BAND.POSSIBLE;
}

/**
 * What one post is to one prompt. A second opinion about exactly this wording wins over the model.
 * @param {Post} post   read by the model
 * @param {ReadPrompt} prompt
 * @param {Settings['strictness']} strictness
 * @returns {{ strength: number, band: number }}
 */
export function judge(post, prompt, strictness) {
  const answer = post.answers[prompt.fingerprint];
  if (answer) return { strength: answer.probability, band: bandOfAnswer(answer) };
  const strength = post.vector ? strengthOf(similarity(post.vector, prompt.vector)) : 0;
  return { strength, band: bandOfModel(post, prompt, strength, LINES[strictness]) };
}

/**
 * What many posts are to one prompt, by position.
 * @typedef {object} Judged
 * @property {Float32Array} strengths
 * @property {Record<Settings['strictness'], Uint8Array>} bands   for every strictness, so that another one needs no comparison
 */

/**
 * The same for a whole collection, with one pass of the vector table for each prompt.
 * @param {Pick<Post, 'answers'|'familiar'>[]} posts   by position in the table
 * @param {import('../engine/vectors.js').Rows} table
 * @param {ReadPrompt[]} prompts
 * @returns {Map<string, Judged>} by fingerprint
 */
export function judgeCollection(posts, table, prompts) {
  const { length } = posts;
  // Few posts have second opinions. Looking for them in every post again for every prompt would take most of the time.
  const answered = prompts.length ? Array.from(posts.keys()).filter((i) => Object.keys(posts[i].answers).length) : [];
  // The bands follow from the exact strengths, not from the rounded ones that are kept.
  const exact = new Float64Array(length);
  return new Map(prompts.map((prompt) => {
    const products = table.products(prompt.vector);
    for (let i = 0; i < length; i++) exact[i] = strengthOf(products[i] * SIMILARITY_UNIT);
    const strengths = new Float32Array(exact);
    const bandsOf = (/** @type {{ match: number, possible: number }} */ lines) => {
      const bands = new Uint8Array(length);
      for (let i = 0; i < length; i++) bands[i] = bandOfModel(posts[i], prompt, exact[i], lines);
      return bands;
    };
    const judged = { strengths, bands: { fewer: bandsOf(LINES.fewer), balanced: bandsOf(LINES.balanced), more: bandsOf(LINES.more) } };
    for (const i of answered) {
      const answer = posts[i].answers[prompt.fingerprint];
      if (!answer) continue;
      strengths[i] = answer.probability;
      for (const bands of Object.values(judged.bands)) bands[i] = bandOfAnswer(answer);
    }
    return [prompt.fingerprint, judged];
  }));
}

/**
 * The same for one prompt and one strictness (eval/matching/compare.mjs).
 * @param {Pick<Post, 'answers'|'familiar'>[]} posts   by position in the table
 * @param {import('../engine/vectors.js').Rows} table
 * @param {ReadPrompt} prompt
 * @param {Settings['strictness']} strictness
 * @returns {{ strengths: Float32Array, bands: Uint8Array }} by position
 */
export function judgeAll(posts, table, prompt, strictness) {
  const { strengths, bands } = /** @type {Judged} */ (judgeCollection(posts, table, [prompt]).get(prompt.fingerprint));
  return { strengths, bands: bands[strictness] };
}

/**
 * The best band of each of some posts, for some prompts. One prompt after the other: that is several times as fast as
 * one post after the other.
 * @param {Uint8Array[]} columns   the bands of a prompt each, by position
 * @param {number[]} positions
 */
export function bestBands(columns, positions) {
  const best = new Uint8Array(positions.length);
  for (const bands of columns) {
    for (let k = 0; k < positions.length; k++) {
      const band = bands[positions[k]];
      if (band > best[k]) best[k] = band;
    }
  }
  return best;
}

/** The prompts that are switched on. @param {Settings} settings @returns {Prompt[]} */
export const activePrompts = (settings) => settings.prompts.filter((prompt) => prompt.enabled);

/** The prompts that decide what is collected. @param {Settings} settings @returns {Prompt[]} */
export const collectingPrompts = (settings) => settings.prompts.filter((prompt) => prompt.enabled && prompt.collects);

/** Where a post is listed. */
export const PLACE = Object.freeze({
  /** in the list */
  LIST: 'list',
  /** under "possible matches" */
  POSSIBLE: 'possible',
  /** it was collected for a prompt that has changed since: behind "no longer match" */
  EARLIER: 'earlier',
  /** nowhere: it matched nothing and is only remembered for a while */
  NOWHERE: 'nowhere'
});

/**
 * @param {Pick<Post, 'favourite'|'kept'|'collected'>} post
 * @param {boolean} isRead      by the model
 * @param {number} band         the best band of all collecting prompts
 * @param {boolean} anyCollects at least one prompt collects; without one, everything that was collected is listed
 * @returns {string} one of PLACE
 */
export function placeOf(post, isRead, band, anyCollects) {
  if (post.favourite || post.kept || (anyCollects && band === BAND.MATCH)) return PLACE.LIST;
  // A post the model has not read yet is shown, not hidden: nobody has said that it does not match.
  if (!anyCollects || !isRead) return post.collected ? PLACE.LIST : PLACE.NOWHERE;
  if (band === BAND.POSSIBLE) return PLACE.POSSIBLE;
  return post.collected ? PLACE.EARLIER : PLACE.NOWHERE;
}

/**
 * The best band of some prompts for one post.
 * @param {Post} post
 * @param {ReadPrompt[]} prompts
 * @param {Settings['strictness']} strictness
 */
export function bestBand(post, prompts, strictness) {
  let best = BAND.NONE;
  for (const prompt of prompts) {
    best = Math.max(best, judge(post, prompt, strictness).band);
    if (best === BAND.MATCH) break; // nothing is better, and the worker asks this about thousands of posts
  }
  return best;
}
