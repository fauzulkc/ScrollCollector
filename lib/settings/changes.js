/**
 * Every way settings can change. The panel sends one change; the service worker applies it with applyChange(), so
 * two quick changes can never overwrite each other. Pure.
 */
import { freeColour, knownTopic, MAXIMUM_IGNORED, MAXIMUM_NAME_LENGTH, MAXIMUM_PER_DAY, MAXIMUM_PROMPTS, MAXIMUM_PROMPT_LENGTH, readSettings, serviceAddress } from './settings.js';
import { typedAddress } from '../identity.js';
import { DEFAULT_SITES, isSharedEnding, normalizeHost, siteMeantBy } from '../sites.js';
import { asText, foldForSearch, foldText } from '../text.js';

/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./settings.js').Prompt} Prompt */
/** @typedef {import('./settings.js').SecondOpinion} SecondOpinion */
/** @typedef {{ address?: string, model?: string }} Service */

/**
 * @typedef {(
 *   { type: 'add-prompt', prompt: { id: string, name?: string, text: string, enabled?: boolean, collects?: boolean, colour?: number }, at?: number } |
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
 *   { type: 'set-second-opinion', value: Partial<Omit<SecondOpinion, 'openai'|'jev'>> & { openai?: Service, jev?: Service } }
 * )} Change
 */

/** A change that cannot be made; `message` is a sentence for the person. */
export class RefusedChange extends Error {}

const SIMPLE = new Set(['hasStarted', 'hasNews', 'paused', 'everySite', 'collectAds', 'rememberSkipped', 'strictness', 'theme']);

const NO_SITE = 'That does not look like a website. Type its address, for example example.com.';
const NO_TOPIC = 'This topic does not exist.';
export const NO_WORD = 'A word needs at least one letter, digit or emoji.';
/** Why an entry of an ignore list is refused. */
const NOTHING_TO_IGNORE = { authors: 'There is nothing to ignore.', sites: NO_SITE, topics: NO_TOPIC, words: NO_WORD, links: 'That is not a link. Copy the whole address, for example https://example.com/a-post.' };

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
        id: change.prompt.id, name: asText(change.prompt.name, MAXIMUM_NAME_LENGTH), text, enabled: change.prompt.enabled !== false, collects: change.prompt.collects !== false, colour: freeColour(next.prompts, change.prompt.colour)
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
      const entryOf = (/** @type {string} */ host) => next.sites.find((site) => site.host === host);
      const host = siteMeantBy(change.host);
      if (!host || isSharedEnding(host)) throw new RefusedChange(NO_SITE);
      // An older version could list 'm.facebook.com' beside 'facebook.com': then each has its own switch.
      const site = entryOf(normalizeHost(change.host)) ?? entryOf(host);
      if (site) site.enabled = change.enabled;
      else next.sites.push({ host, enabled: change.enabled });
      break;
    }
    case 'remove-site':
      if (DEFAULT_SITES.some((site) => site.host === normalizeHost(change.host))) throw new RefusedChange('This site can be switched off but not removed.');
      next.sites = next.sites.filter((site) => site.host !== normalizeHost(change.host));
      break;
    case 'ignore': {
      const value = ignoredEntry(change);
      const list = next.ignored[change.list];
      if (!value) throw new RefusedChange(NOTHING_TO_IGNORE[change.list]);
      if (list.some((entry) => foldForSearch(entry) === foldForSearch(value))) break;
      if (list.length >= MAXIMUM_IGNORED) throw new RefusedChange(`This list can hold at most ${MAXIMUM_IGNORED} entries.`);
      list.push(value);
      break;
    }
    case 'stop-ignoring': {
      // The list can hold an entry of an older version that would be refused now.
      const value = foldForSearch(ignoredEntry(change) || change.value);
      next.ignored[change.list] = next.ignored[change.list].filter((entry) => foldForSearch(entry) !== value);
      break;
    }
    case 'show-topic':
      next.hiddenTopics = next.hiddenTopics.filter((id) => id !== change.topic);
      if (!change.shown) next.hiddenTopics.push(change.topic);
      break;
    case 'set':
      // What readSettings() does not leave as it is, it does not know.
      if (!SIMPLE.has(change.name) || readSettings({ [change.name]: change.value })[change.name] !== change.value) throw new RefusedChange('This setting does not exist.');
      /** @type {any} */ (next)[change.name] = change.value;
      break;
    case 'set-second-opinion':
      next.secondOpinion = changedOpinion(next.secondOpinion, change.value);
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
  if (!/[\p{L}\p{N}]/u.test(words)) throw new RefusedChange('Write what you are looking for.');
  if (words.length > MAXIMUM_PROMPT_LENGTH) throw new RefusedChange(`A prompt can have at most ${MAXIMUM_PROMPT_LENGTH} characters.`);
  return words;
}

/** Whether a text can be ignored as a word. A sign by itself would hide every post with that sign. @param {string} text */
export const isWord = (text) => /[\p{L}\p{N}\p{Extended_Pictographic}\p{RGI_Emoji}]/v.test(text);

/** An entry in the form an ignore list keeps it, '' when nothing can be found with it. @param {{ list: string, value: string }} change */
function ignoredEntry({ list, value }) {
  const text = asText(value, 2000);
  switch (list) {
    case 'authors':
      return text;
    case 'words':
      return isWord(text) ? text : '';
    case 'sites':
      return siteMeantBy(text);
    case 'topics':
      return knownTopic(text);
    case 'links':
      return typedAddress(text);
    default:
      throw new RefusedChange('Unknown list.');
  }
}

/**
 * Refuses what readSettings() would replace: a question must never go to another service or address than the one the
 * person typed, or more often.
 * @param {SecondOpinion} before
 * @param {Extract<Change, { type: 'set-second-opinion' }>['value']} value
 * @returns {SecondOpinion}
 */
function changedOpinion(before, { openai, jev, ...simple }) {
  const wanted = { ...before, ...simple, openai: { ...before.openai, ...openai }, jev: { ...before.jev, ...jev } };
  const { secondOpinion } = readSettings({ secondOpinion: wanted });
  if (![wanted.openai, wanted.jev].every(({ address }) => serviceAddress(address))) throw new RefusedChange('This address cannot be used. It has to begin with https://, or be on this computer.');
  if (secondOpinion.cloud !== wanted.cloud) throw new RefusedChange('This service does not exist.');
  if (secondOpinion.perDay !== wanted.perDay) throw new RefusedChange(`Type a whole number from 0 to ${MAXIMUM_PER_DAY.toLocaleString('en-US')}.`);
  return secondOpinion;
}
