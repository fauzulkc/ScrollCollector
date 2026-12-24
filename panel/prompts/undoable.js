/** Switching a prompt off and removing it: the message says what that changes, and takes it back. */
import { collectingPrompts } from '../../lib/matching/matching.js';
import { applyChange } from '../../lib/settings/changes.js';
import { counted } from '../format.js';
import { listOf, studyAfter } from './finds.js';
import { calledPrompt, collectedNow } from './words.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../../lib/settings/settings.js').Prompt} Prompt */

/** How long a message can be answered with "Undo": as long as for removed posts. */
export const UNDO_SECONDS = 10;

/**
 * @param {Store} store
 * @param {import('../../lib/settings/changes.js').Change} change
 * @returns {string} what is collected after a change that takes away the last prompt that collects; '' after any other
 */
function collectedWithoutPrompts({ settings: before, status }, change) {
  const settings = applyChange(before, change);
  return collectingPrompts(before).length && !collectingPrompts(settings).length ? collectedNow({ settings, status }) : '';
}

/**
 * @param {Store} store
 * @param {Prompt} prompt
 * @param {{ enabled: boolean } | { collects: boolean }} switched
 */
export async function switchPrompt(store, { id, enabled, collects }, switched) {
  const change = /** @type {const} */ ({ type: 'edit-prompt', id, ...switched });
  const effect = collectedWithoutPrompts(store, change);
  const { ok } = await store.change(change);
  if (ok && effect) store.notify(effect, { label: 'Undo', run: () => store.change({ type: 'edit-prompt', id, enabled, collects }) }, UNDO_SECONDS);
}

/** @param {Store} store @param {Prompt} prompt @param {() => void} onUndo */
export async function removePrompt(store, prompt, onUndo) {
  const { id, enabled } = prompt;
  const at = store.settings.prompts.findIndex((other) => other.id === id);
  const change = /** @type {const} */ ({ type: 'remove-prompt', id });
  const lost = listOf(store.study).all - listOf(studyAfter(store, change)).all;
  const effect = collectedWithoutPrompts(store, change) || (lost > 0 ? `${counted(lost, 'post')} ${lost === 1 ? 'is' : 'are'} no longer listed.` : '');
  const { ok } = await store.change(change);
  if (!ok) return;
  store.notify(`${calledPrompt(prompt)} was removed. ${effect}`.trim(), { label: 'Undo', run: async () => {
    onUndo();
    await store.change({ type: 'add-prompt', prompt, at });
    // An added prompt is always switched on.
    if (!enabled) await store.change({ type: 'edit-prompt', id, enabled });
  } }, UNDO_SECONDS);
}
