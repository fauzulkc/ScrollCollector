/**
 * Every way settings can change. The panel sends one change; the service worker applies it with applyChange(), so
 * two quick changes can never overwrite each other. Pure.
 */
import { asText, IGNORE_LISTS, MAXIMUM_IGNORED, MAXIMUM_NAME_LENGTH, MAXIMUM_PROMPTS, MAXIMUM_PROMPT_LENGTH, readSettings } from './settings.js';
import { DEFAULT_SITES, normalizeHost } from '../sites.js';
import { foldText } from '../text.js';

/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./settings.js').Prompt} Prompt */

/**
 * @typedef {(
 *   { type: 'add-prompt', prompt: { id: string, name?: string, text: string, collects?: boolean }, at?: number } |
 *   { type: 'edit-prompt', id: string, name?: string, text?: string, enabled?: boolean, collects?: boolean } |
 *   { type: 'move-prompt', id: string, to: number } |
 *   { type: 'remove-prompt', id: string } |
 *   { type: 'set-site', host: string, enabled: boolean } |
 *   { type: 'remove-site', host: string } |
 *   { type: 'ignore', list: 'authors'|'sites'|'topics'|'words'|'links', value: string } |
 *   { type: 'stop-ignoring', list: 'authors'|'sites'|'topics'|'words'|'links', value: string } |
 *   { type: 'show-topic', topic: string, shown: boolean } |
 *   { type: 'set', name: 'hasStarted'|'hasNews'|'paused'|'everySite'|'collectAds'|'rememberSkipped', value: boolean } |
 *   { type: 'set', name: 'strictness'|'theme', value: string } |
 *   { type: 'set-second-opinion', value: Partial<import('./settings.js').SecondOpinion> }
 * )} Change
 */

/** A change that cannot be made; `message` is a sentence for the person. */
export class RefusedChange extends Error {}

const SIMPLE = new Set(['hasStarted', 'hasNews', 'paused', 'everySite', 'collectAds', 'rememberSkipped', 'strictness', 'theme']);

/**
 * @param {Settings} settings   not modified
 * @param {Change} change
 * @returns {Settings} complete, valid settings
 */
export function applyChange(settings, change) {
  const next = structuredClone(settings);
  switch (change.type) {
    case 'add-prompt': {
      const text = promptText(change.prompt.text);
      if (next.prompts.length >= MAXIMUM_PROMPTS) throw new RefusedChange(`There can be at most ${MAXIMUM_PROMPTS} prompts.`);
      if (next.prompts.some((prompt) => prompt.id === change.prompt.id)) throw new RefusedChange('This prompt exists already.');
      if (next.prompts.some((prompt) => foldText(prompt.text) === foldText(text))) throw new RefusedChange('You already have a prompt with these words.');
      next.prompts.splice(change.at ?? next.prompts.length, 0, {
        id: change.prompt.id, name: asText(change.prompt.name, MAXIMUM_NAME_LENGTH), text, enabled: true, collects: change.prompt.collects !== false
      });
      break;
    }
    case 'edit-prompt': {
      const prompt = promptOf(next, change.id);
      if (change.text !== undefined) {
        const text = promptText(change.text);
        if (next.prompts.some((other) => other !== prompt && foldText(other.text) === foldText(text))) throw new RefusedChange('You already have a prompt with these words.');
        prompt.text = text;
      }
      if (change.name !== undefined) prompt.name = asText(change.name, MAXIMUM_NAME_LENGTH);
      if (change.enabled !== undefined) prompt.enabled = change.enabled;
      if (change.collects !== undefined) prompt.collects = change.collects;
      break;
    }
    case 'move-prompt': {
      const prompt = promptOf(next, change.id);
      next.prompts = next.prompts.filter((other) => other !== prompt);
      next.prompts.splice(Math.max(0, change.to), 0, prompt);
      break;
    }
    case 'remove-prompt': {
      const removed = promptOf(next, change.id);
      next.prompts = next.prompts.filter((prompt) => prompt !== removed);
      break;
    }
    case 'set-site': {
      const host = normalizeHost(change.host);
      if (!host) throw new RefusedChange('That does not look like a website. Type its address, for example example.com.');
      const site = next.sites.find((candidate) => candidate.host === host);
      if (site) site.enabled = change.enabled;
      else next.sites.push({ host, enabled: change.enabled });
      break;
    }
    case 'remove-site':
      if (DEFAULT_SITES.some((site) => site.host === normalizeHost(change.host))) throw new RefusedChange('This site can be switched off but not removed.');
      next.sites = next.sites.filter((site) => site.host !== normalizeHost(change.host));
      break;
    case 'ignore': {
      const value = ignoredValue(change);
      const list = next.ignored[change.list];
      if (list.length >= MAXIMUM_IGNORED) throw new RefusedChange(`This list can hold at most ${MAXIMUM_IGNORED} entries.`);
      if (!list.some((entry) => foldText(entry) === foldText(value))) list.push(value);
      break;
    }
    case 'stop-ignoring':
      if (!IGNORE_LISTS.includes(change.list)) throw new RefusedChange('Unknown list.');
      next.ignored[change.list] = next.ignored[change.list].filter((entry) => foldText(entry) !== foldText(change.value));
      break;
    case 'show-topic':
      next.hiddenTopics = next.hiddenTopics.filter((id) => id !== change.topic);
      if (!change.shown) next.hiddenTopics.push(change.topic);
      break;
    case 'set':
      if (!SIMPLE.has(change.name)) throw new RefusedChange('Unknown setting.');
      /** @type {any} */ (next)[change.name] = change.value;
      break;
    case 'set-second-opinion':
      next.secondOpinion = { ...next.secondOpinion, ...change.value };
      break;
    default:
      throw new RefusedChange('Unknown change.');
  }
  return readSettings(next);
}

/** @param {Settings} settings @param {string} id */
function promptOf(settings, id) {
  const prompt = settings.prompts.find((candidate) => candidate.id === id);
  if (!prompt) throw new RefusedChange('This prompt does not exist any more.');
  return prompt;
}

/** @param {string} text */
function promptText(text) {
  const words = String(text ?? '').trim();
  if (!words) throw new RefusedChange('Write what you are looking for.');
  if (words.length > MAXIMUM_PROMPT_LENGTH) throw new RefusedChange(`A prompt can have at most ${MAXIMUM_PROMPT_LENGTH} characters.`);
  return words;
}

/** @param {{ list: string, value: string }} change */
function ignoredValue({ list, value }) {
  if (!IGNORE_LISTS.includes(/** @type {any} */ (list))) throw new RefusedChange('Unknown list.');
  const text = list === 'sites' ? normalizeHost(value) : asText(value, 2000);
  if (!text) throw new RefusedChange(list === 'sites' ? 'That does not look like a website.' : 'There is nothing to ignore.');
  return text;
}
