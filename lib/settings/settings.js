/**
 * What a person chose. One object under one key of chrome.storage.local; the service worker is its only writer.
 *
 * Only choices are stored: readSettings() fills in everything else, so a later version can change a default and a
 * damaged or older object still gives complete, valid settings.
 */
import { DEFAULT_SITES, normalizeHost, siteMeantBy } from '../sites.js';
import { asText, cut } from '../text.js';
import { TOPICS } from '../matching/topics.js';

export const SETTINGS_KEY = 'settings';
export const SETTINGS_VERSION = 4;

export const MAXIMUM_PROMPTS = 50;
export const MAXIMUM_PROMPT_LENGTH = 1000;
export const MAXIMUM_NAME_LENGTH = 60;
export const MAXIMUM_IGNORED = 500;
/** Of an entry in an ignore list. */
export const LONGEST_WORD = 2000;
/** The highest limit of cloud questions a day. */
export const MAXIMUM_PER_DAY = 100_000;

/**
 * @typedef {object} Prompt
 * @property {string} id
 * @property {string} name      '' = the panel shows the beginning of the text
 * @property {string} text      what the person is looking for, in their own words
 * @property {boolean} enabled  false = switched off: kept for later, not used for anything
 * @property {boolean} collects false = it only sorts: its matches can be looked at, but it does not decide what is collected
 * @property {number} colour    the number of its colour (panel/format.js), its own for as long as the prompt is there: people know it by that
 */

/**
 * @typedef {object} Ignored
 * @property {string[]} authors
 * @property {string[]} sites
 * @property {string[]} topics   topic ids
 * @property {string[]} words
 * @property {string[]} links
 */

/**
 * @typedef {object} SecondOpinion   who is asked about a possible match
 * @property {boolean} browser       the browser's own model, when it has one (on the device)
 * @property {'none'|'openai'|'jev'} cloud   at most one cloud service, never by default
 * @property {boolean} sendAuthor    include the author's name in a cloud question
 * @property {number} perDay         most cloud questions a day
 * @property {{ address: string, model: string }} openai
 * @property {{ address: string, model: string }} jev
 */

/**
 * @typedef {object} Settings
 * @property {number} version
 * @property {boolean} hasStarted    the person has read what is read and where it stays, and said yes; before that no page is read
 * @property {boolean} hasNews       an update reads or keeps something differently, and the person has not been told yet (panel/WhatChanged.jsx)
 * @property {boolean} paused
 * @property {Prompt[]} prompts      in the person's order
 * @property {'fewer'|'balanced'|'more'} strictness
 * @property {{ host: string, enabled: boolean }[]} sites   the default sites, then the person's own
 * @property {boolean} everySite     also read websites that are not in the list
 * @property {Ignored} ignored
 * @property {string[]} hiddenTopics topic ids that are not used as labels
 * @property {boolean} collectAds
 * @property {boolean} rememberSkipped   keep recent posts that matched nothing, so that a new prompt can find them
 * @property {SecondOpinion} secondOpinion
 * @property {'system'|'light'|'dark'} theme
 */

export const STRICTNESS = /** @type {const} */ (['fewer', 'balanced', 'more']);
export const THEMES = /** @type {const} */ (['system', 'light', 'dark']);
export const IGNORE_LISTS = /** @type {const} */ (['authors', 'sites', 'topics', 'words', 'links']);
export const CLOUD_PROVIDERS = /** @type {const} */ (['openai', 'jev']);

/** @returns {Settings} a fresh, complete copy */
export function defaultSettings() {
  return {
    version: SETTINGS_VERSION,
    hasStarted: false,
    hasNews: false,
    paused: false,
    prompts: [],
    strictness: 'balanced',
    sites: DEFAULT_SITES.map(({ host }) => ({ host, enabled: true })),
    everySite: false,
    ignored: { authors: [], sites: [], topics: [], words: [], links: [] },
    hiddenTopics: [],
    collectAds: false,
    rememberSkipped: false,
    secondOpinion: {
      browser: true,
      cloud: 'none',
      sendAuthor: false,
      perDay: 1000,
      openai: { address: 'https://api.openai.com/v1', model: 'gpt-6-luna' },
      jev: { address: 'https://api.typesafe.ai', model: 'jev-latest' }
    },
    theme: 'system'
  };
}

/**
 * Complete, valid settings from whatever is stored.
 * @param {unknown} stored
 * @returns {Settings}
 */
export function readSettings(stored) {
  const settings = defaultSettings();
  const from = asObject(stored);
  const opinion = asObject(from.secondOpinion);
  for (const name of /** @type {const} */ (['hasStarted', 'hasNews', 'paused', 'everySite', 'collectAds', 'rememberSkipped'])) settings[name] = asBoolean(from[name], settings[name]);
  settings.strictness = STRICTNESS.includes(from.strictness) ? from.strictness : settings.strictness;
  settings.theme = THEMES.includes(from.theme) ? from.theme : settings.theme;
  settings.prompts = readPrompts(from.prompts);
  settings.sites = readSites(from.sites, settings.sites);
  const { authors, sites, topics, words, links } = asObject(from.ignored);
  settings.ignored = { authors: readTexts(authors), sites: readTexts(sites, siteMeantBy), topics: readTexts(topics, knownTopic), words: readTexts(words), links: readTexts(links) };
  settings.hiddenTopics = readTexts(from.hiddenTopics, knownTopic);
  const { secondOpinion } = settings;
  secondOpinion.browser = asBoolean(opinion.browser, secondOpinion.browser);
  secondOpinion.sendAuthor = asBoolean(opinion.sendAuthor, secondOpinion.sendAuthor);
  secondOpinion.cloud = CLOUD_PROVIDERS.includes(opinion.cloud) ? opinion.cloud : 'none';
  secondOpinion.perDay = Number.isInteger(opinion.perDay) && opinion.perDay >= 0 && opinion.perDay <= MAXIMUM_PER_DAY ? opinion.perDay : secondOpinion.perDay;
  for (const provider of CLOUD_PROVIDERS) {
    const service = asObject(opinion[provider]);
    secondOpinion[provider].address = serviceAddress(service.address) || secondOpinion[provider].address;
    secondOpinion[provider].model = asText(service.model, 100) || secondOpinion[provider].model;
  }
  return settings;
}

/**
 * What is stored of settings: the lists, and every single value that is not the default.
 * @param {Settings} settings
 * @returns {object} readSettings() makes the same settings of it
 */
export const choicesIn = (settings) => ({ ...withoutDefaults(settings, defaultSettings()), version: SETTINGS_VERSION });

/** @param {Record<string, any>} values @param {Record<string, any>} defaults @returns {Record<string, any>} */
const withoutDefaults = (values, defaults) => Object.fromEntries(Object.entries(values)
  .filter(([name, value]) => value !== defaults[name])
  .map(([name, value]) => [name, Array.isArray(value) || typeof value !== 'object' ? value : withoutDefaults(value, defaults[name])]));

/**
 * The address of a cloud service: https, or http for a server on this computer.
 * @param {unknown} value
 * @returns {string} without a trailing slash, '' when it is not acceptable
 */
export function serviceAddress(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return '';
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'; // as in the manifest, which cannot name [::1]
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) return '';
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/** @param {unknown} value @returns {Record<string, any>} */
const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? /** @type {any} */ (value) : {});
/** @param {unknown} value @param {boolean} otherwise */
const asBoolean = (value, otherwise) => (typeof value === 'boolean' ? value : otherwise);
/** @param {string} id @returns {string} '' when there is no such topic */
export const knownTopic = (id) => (TOPICS.some((topic) => topic.id === id) ? id : '');

/**
 * @param {unknown} value
 * @param {(entry: string) => string} [read]   gives an entry the form it is kept in, '' when it means nothing
 * @returns {string[]} without empty entries and repeats
 */
function readTexts(value, read = (entry) => entry) {
  const texts = (Array.isArray(value) ? value : []).map((entry) => read(asText(entry, LONGEST_WORD))).filter(Boolean);
  return [...new Set(texts)].slice(0, MAXIMUM_IGNORED);
}

/** As many as there can be prompts, so that no two have to share one. */
const COLOURS = Array.from({ length: MAXIMUM_PROMPTS }, (_, colour) => colour);

/**
 * @param {Prompt[]} prompts
 * @param {unknown} [wanted]   the one a prompt had before
 * @returns {number} a colour that none of the prompts has: the wanted one, or else the lowest
 */
export function freeColour(prompts, wanted) {
  const free = COLOURS.filter((colour) => !prompts.some((prompt) => prompt.colour === colour));
  return free.find((colour) => colour === wanted) ?? free[0];
}

/** @param {unknown} value @returns {Prompt[]} */
function readPrompts(value) {
  const read = new Map();
  for (const entry of Array.isArray(value) ? value : []) {
    const { id, name, text, enabled, collects, colour } = asObject(entry);
    if (typeof id !== 'string' || !id || read.has(id) || !asText(text, MAXIMUM_PROMPT_LENGTH)) continue;
    read.set(id, { id, name: asText(name, MAXIMUM_NAME_LENGTH), text: cut(text.trim(), MAXIMUM_PROMPT_LENGTH), enabled: asBoolean(enabled, true), collects: asBoolean(collects, true), colour });
  }
  const prompts = [...read.values()].slice(0, MAXIMUM_PROMPTS);
  // Older versions stored no colour: a prompt had that of its place in the list. Given in this order, each keeps the one it had.
  const without = prompts.filter(({ colour }, at) => !COLOURS.includes(colour) || prompts.findIndex((prompt) => prompt.colour === colour) < at);
  for (const prompt of without) prompt.colour = freeColour(prompts);
  return prompts;
}

/** @param {unknown} value @param {Settings['sites']} defaults @returns {Settings['sites']} */
function readSites(value, defaults) {
  const sites = new Map(defaults.map((site) => [site.host, site]));
  for (const entry of Array.isArray(value) ? value : []) {
    const { host, enabled } = asObject(entry);
    const normalized = normalizeHost(host);
    if (normalized) sites.set(normalized, { host: normalized, enabled: asBoolean(enabled, true) });
  }
  return [...sites.values()];
}
