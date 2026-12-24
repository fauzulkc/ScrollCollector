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

/**
 * @param {Pick<Post, 'answers'|'familiar'>} post
 * @param {Pick<ReadPrompt, 'fingerprint'|'familiar'>} prompt
 * @param {number} strength   of the model
 * @param {{ match: number, possible: number }} lines
 */
function bandOf(post, prompt, strength, lines) {
  const answer = post.answers[prompt.fingerprint];
  if (answer) {
    if (Math.abs(answer.probability - 0.5) < UNSURE_MARGIN) return BAND.POSSIBLE;
    return answer.probability > 0.5 ? BAND.MATCH : BAND.NONE;
  }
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
  const strength = post.vector ? strengthOf(similarity(post.vector, prompt.vector)) : 0;
  return { strength: answer ? answer.probability : strength, band: bandOf(post, prompt, strength, LINES[strictness]) };
}

/**
 * The same for a whole collection, with one pass of the vector table.
 * @param {Pick<Post, 'answers'|'familiar'>[]} posts   by position in the table
 * @param {import('../engine/vectors.js').VectorTable} table
 * @param {ReadPrompt} prompt
 * @param {Settings['strictness']} strictness
 * @returns {{ strengths: Float32Array, bands: Uint8Array }} by position
 */
export function judgeAll(posts, table, prompt, strictness) {
  const products = table.products(prompt.vector);
  const lines = LINES[strictness];
  const strengths = new Float32Array(posts.length);
  const bands = new Uint8Array(posts.length);
  for (let i = 0; i < posts.length; i++) {
    const strength = strengthOf(products[i] * SIMILARITY_UNIT);
    const answer = posts[i].answers[prompt.fingerprint];
    strengths[i] = answer ? answer.probability : strength;
    bands[i] = bandOf(posts[i], prompt, strength, lines);
  }
  return { strengths, bands };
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
  for (const prompt of prompts) best = Math.max(best, judge(post, prompt, strictness).band);
  return best;
}
