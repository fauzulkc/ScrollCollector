/**
 * What prompts find among the posts that are there: now, and after a change nobody has made yet. panel/view.js does the
 * counting, so a number on this page is always the length of a list on the Posts page.
 */
import { fingerprint } from '../../lib/matching/matching.js';
import { applyChange } from '../../lib/settings/changes.js';
import { arrange, NO_CHOICES } from '../view.js';
import { NEW } from './drafts.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../view.js').Study} Study */
/** @typedef {import('../../lib/settings/changes.js').Change} Change */

/** What the Posts page lists under a prompt, or without one. @param {Study} study @param {string|null} [prompt] its id */
export const listOf = (study, prompt = null) => arrange(study, { ...NO_CHOICES, prompt });

/** @typedef {{ matches: number, possible: number }} Found   how long the two lists are that the Posts page has under a prompt */

/** The same as numbers, for every prompt at once: there can be fifty. @param {Study} study @returns {Map<string, Found>} by prompt id */
export function countFinds(study) {
  const { prompts, possiblePrompts } = arrange(study, NO_CHOICES);
  return new Map([...prompts].map(([id, matches]) => [id, { matches, possible: possiblePrompts.get(id) ?? 0 }]));
}

/**
 * @param {Store} store
 * @param {Change} change   fails as it would in the worker when it cannot be made
 * @param {Store['readings']} [readings]   of words that are not saved yet
 * @returns {Study} what the panel would work with after the change
 */
export const studyAfter = (store, change, readings) => store.studyWith(applyChange(store.settings, change), { ...store.readings, ...readings });

/**
 * What words that are not saved yet would find.
 * @param {Store} store
 * @param {string|undefined} id   of the prompt that is reworded; undefined: a new one
 * @param {import('./reading.js').TextReading} reading
 */
export function findsOf(store, id, { text, vector, familiar }) {
  /** @type {Change} */
  const change = id ? { type: 'edit-prompt', id, text, enabled: true } : { type: 'add-prompt', prompt: { id: NEW, text } };
  return listOf(studyAfter(store, change, { [fingerprint(text)]: { vector, familiar } }), id ?? NEW);
}
