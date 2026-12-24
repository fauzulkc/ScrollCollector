/**
 * What the panel shows, computed from facts. Pure.
 *
 * It happens in two steps. study() works out everything that depends on posts and settings: which prompts each post
 * matches, its topic, and where it belongs. arrange() applies what the person is looking at right now: a prompt, a
 * filter, words. Typing in the search box only repeats the second step.
 */
import { BAND, judgeAll, PLACE, placeOf } from '../lib/matching/matching.js';
import { computeTopics } from '../lib/matching/topics.js';
import { foldForSearch, foldText } from '../lib/text.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */

/** A post as the panel keeps it: its vector sits in the table, at the same position as the post in the list. */
/** @typedef {Omit<Post, 'vector'> & { isRead: boolean }} PanelPost */

/**
 * @typedef {object} Facts
 * @property {PanelPost[]} posts                                     in no particular order
 * @property {import('../lib/engine/vectors.js').VectorTable} table  position = position in `posts`
 * @property {ReadPrompt[]} prompts                                  switched on and read by the model, in the person's order
 * @property {boolean} knowsPrompts                                  false while a collecting prompt has not been read
 * @property {import('../lib/settings/settings.js').Settings} settings
 * @property {import('../lib/matching/ignore.js').IgnoreRules} rules
 * @property {Map<string, any>} [known]   what was computed from the same posts before, by what else it depends on
 */

/**
 * @typedef {object} Study   by position, unless it says otherwise
 * @property {PanelPost[]} posts
 * @property {ReadPrompt[]} prompts
 * @property {Map<string, { strengths: Float32Array, bands: Uint8Array }>} judged   by prompt id
 * @property {(string|null)[]} topics    topic ids: the person's, else the computed one
 * @property {string[]} places           PLACE, or 'ignored'
 * @property {string[]} authors          keys, '' = unknown
 * @property {number[]} newestFirst      positions
 */

/** Hidden by an ignore list. */
export const IGNORED = 'ignored';

/** The topic filter for posts without a topic. */
export const NO_TOPIC = 'none';

/** @param {Facts} facts @returns {Study} */
export function study({ posts, table, prompts, knowsPrompts, settings, rules, known = new Map() }) {
  /** @template T @param {string} name @param {() => T} compute @returns {T} */
  const once = (name, compute) => {
    if (!known.has(name)) known.set(name, compute());
    return known.get(name);
  };
  const judged = new Map(prompts.map((prompt) => [prompt.id, once(`${settings.strictness} ${prompt.fingerprint}`, () => judgeAll(posts, table, prompt, settings.strictness))]));
  const collecting = prompts.filter((prompt) => prompt.collects).map((prompt) => /** @type {{ bands: Uint8Array }} */ (judged.get(prompt.id)).bands);
  const computed = once(`topics without ${settings.hiddenTopics}`, () => computeTopics(table, settings.hiddenTopics));
  const topics = posts.map((post, i) => post.topic ?? (post.isRead ? computed[i] : null));
  const places = posts.map((post, i) => {
    const band = collecting.reduce((best, bands) => Math.max(best, bands[i]), BAND.NONE);
    const place = placeOf(post, post.isRead && knowsPrompts, band, collecting.length > 0 || !knowsPrompts);
    if (post.favourite || post.kept) return place;
    // An ignored topic is a guess of the model, so it never outweighs a match with the person's own words.
    return rules.reasonOf(post) || (band < BAND.MATCH && rules.isIgnoredTopic(topics[i])) ? IGNORED : place;
  });
  const newestFirst = once('newest first', () => posts.map((_, i) => i).sort((a, b) => posts[b].at - posts[a].at || posts[b].row - posts[a].row));
  return { posts, prompts, judged, topics, places, authors: once('authors', () => authorKeys(posts)), newestFirst };
}

/** One name on one site, however it is written; '' = unknown. @param {PanelPost} post */
const nameOf = (post) => (post.author ? `${post.site} ${foldText(post.author)}` : '');

/**
 * Tells people apart. Two people can have one name, so an author is their profile address; a post without one goes to
 * the only person of that name on its site, if there is exactly one.
 * @param {PanelPost[]} posts
 * @returns {string[]}
 */
function authorKeys(posts) {
  /** @type {Map<string, Set<string>>} */
  const addresses = new Map();
  const names = posts.map(nameOf);
  posts.forEach((post, i) => {
    if (!names[i] || !post.authorUrl) return;
    const known = addresses.get(names[i]);
    if (known) known.add(post.authorUrl);
    else addresses.set(names[i], new Set([post.authorUrl]));
  });
  return posts.map((post, i) => {
    if (!names[i] || post.authorUrl) return names[i] && post.authorUrl;
    const known = addresses.get(names[i]);
    return known?.size === 1 ? [...known][0] : names[i];
  });
}

/**
 * An author somebody has chosen. The key of a post without a profile address changes when an address becomes known, and
 * again with a second person of that name. So a choice remembers every key that led to this author when it was made;
 * and the name, which is needed longer than there are posts.
 * @typedef {{ name: string, keys: string[] }} ChosenAuthor
 */

/** @param {Study} study @param {string} key   as in Study.authors and View.authors @returns {ChosenAuthor} */
export function authorToChoose({ posts, authors, newestFirst }, key) {
  const names = new Set(posts.filter((_, i) => authors[i] === key).map(nameOf));
  // A name that somebody else has too does not say who wrote a post.
  for (const post of posts) if (post.authorUrl && post.authorUrl !== key) names.delete(nameOf(post));
  return { name: posts[newestFirst.find((position) => authors[position] === key) ?? -1]?.author ?? '', keys: [...new Set([key, ...names])] };
}

/** The keys of a chosen author now: an address may have become known for the name since. @param {Study} study @param {ChosenAuthor} author */
export function keysNow({ posts, authors }, { keys }) {
  const [key] = keys;
  const position = keys.length > 1 ? -1 : posts.findIndex((post) => !post.authorUrl && key.startsWith(post.site) && nameOf(post) === key);
  return new Set([...keys, authors[position] ?? key]);
}

/**
 * What the person is looking at. null = no such filter.
 * @typedef {object} Choices
 * @property {string|null} prompt      id
 * @property {string|null} topic       id, or NO_TOPIC
 * @property {string|null} site
 * @property {ChosenAuthor|null} author
 * @property {boolean} favourites      only favourites
 * @property {string} words            every word must occur, in any order, in text, author or site
 * @property {'strongest'|'newest'} order   under a prompt; without one the list is always newest first
 */

/** @type {Readonly<Choices>} */
export const NO_CHOICES = Object.freeze({ prompt: null, topic: null, site: null, author: null, favourites: false, words: '', order: 'strongest' });

/** @typedef {{ value: string, count: number }} Option */

/**
 * @typedef {object} View
 * @property {number[]} list         positions in the order they are shown
 * @property {number[]} possible     possible matches, in the same order
 * @property {number[]} earlier      collected for prompts that have changed since; only without a prompt filter
 * @property {number} all            how many posts "all" opens (no prompt, the other filters stay)
 * @property {Map<string, number>} prompts   how many posts each prompt opens
 * @property {number} favourites     how many posts the favourites filter opens
 * @property {Option[]} topics       most frequent first; every count is the length of the list the option opens
 * @property {Option[]} sites
 * @property {Option[]} authors
 * @property {number} ignored        collected posts that only an ignore list hides
 */

const TOPIC = 1;
const SITE = 2;
const AUTHOR = 4;
const FAVOURITES = 8;
const WORDS = 16;

/**
 * One pass over the posts. A filter's options are counted under all the other filters, so that the number beside an
 * option is the length of the list it opens (docs/DESIGN.md P-2): a post that fails exactly one filter counts for
 * the options of that filter, one that fails none counts everywhere.
 * @param {Study} study
 * @param {Choices} choices
 * @returns {View}
 */
export function arrange(study, choices) {
  const { posts, prompts, judged, topics, places, authors, newestFirst } = study;
  const words = foldForSearch(choices.words).split(' ').filter(Boolean);
  const chosenAuthor = choices.author && keysNow(study, choices.author);
  const chosen = choices.prompt === null ? undefined : judged.get(choices.prompt);
  /** @type {View} */
  const view = { list: [], possible: [], earlier: [], all: 0, prompts: new Map(prompts.map(({ id }) => [id, 0])), favourites: 0, topics: [], sites: [], authors: [], ignored: 0 };
  /** @type {Map<string, number>} */
  const topicCounts = new Map();
  /** @type {Map<string, number>} */
  const siteCounts = new Map();
  /** @type {Map<string, number>} */
  const authorCounts = new Map();

  for (const i of newestFirst) {
    const post = posts[i];
    const place = places[i];
    const topic = topics[i] ?? NO_TOPIC;
    const failed = (choices.topic !== null && choices.topic !== topic ? TOPIC : 0)
      | (choices.site !== null && choices.site !== post.site ? SITE : 0)
      | (chosenAuthor && !chosenAuthor.has(authors[i]) ? AUTHOR : 0)
      | (choices.favourites && !post.favourite ? FAVOURITES : 0)
      | (words.length && !hasWords(post, words) ? WORDS : 0);
    if (place === IGNORED) {
      if (!failed && post.collected) view.ignored++;
      continue;
    }
    const isOwned = place === PLACE.LIST || post.collected;
    if (!failed) {
      if (place === PLACE.LIST) view.all++;
      for (const { id } of prompts) {
        if (isOwned && /** @type {{ bands: Uint8Array }} */ (judged.get(id)).bands[i] === BAND.MATCH) view.prompts.set(id, (view.prompts.get(id) ?? 0) + 1);
      }
    }
    const isListed = chosen ? isOwned && chosen.bands[i] === BAND.MATCH : place === PLACE.LIST;
    if (isListed) {
      if (!failed) view.list.push(i);
      if ((!failed || failed === FAVOURITES) && post.favourite) view.favourites++;
      if (!failed || failed === TOPIC) topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      if (!failed || failed === SITE) siteCounts.set(post.site, (siteCounts.get(post.site) ?? 0) + 1);
      if ((!failed || failed === AUTHOR) && authors[i]) authorCounts.set(authors[i], (authorCounts.get(authors[i]) ?? 0) + 1);
    } else if (!failed) {
      if (chosen ? chosen.bands[i] === BAND.POSSIBLE : place === PLACE.POSSIBLE) view.possible.push(i);
      else if (!chosen && place === PLACE.EARLIER) view.earlier.push(i);
    }
  }
  if (chosen) {
    // The sort is stable, so equally strong posts stay newest first.
    if (choices.order === 'strongest') view.list.sort((a, b) => chosen.strengths[b] - chosen.strengths[a]);
    view.possible.sort((a, b) => chosen.strengths[b] - chosen.strengths[a]);
  }
  view.topics = optionsOf(topicCounts);
  view.sites = optionsOf(siteCounts);
  view.authors = optionsOf(authorCounts);
  return view;
}

/** @param {Map<string, number>} counts @returns {Option[]} */
const optionsOf = (counts) => [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));

/** What a search looks at, folded once per post. @type {WeakMap<PanelPost, string>} */
const searchTexts = new WeakMap();

/** @param {PanelPost} post @param {string[]} words */
function hasWords(post, words) {
  let text = searchTexts.get(post);
  if (text === undefined) {
    text = foldForSearch(`${post.author} ${post.site} ${post.text}`);
    searchTexts.set(post, text);
  }
  return words.every((word) => /** @type {string} */ (text).includes(word));
}

/**
 * The prompts a post matches or possibly matches, in the person's order (docs/DESIGN.md D-3).
 * @param {Study} study
 * @param {number} position
 * @returns {{ prompt: ReadPrompt, strength: number, band: number, by: 'model'|'browser'|'openai'|'jev' }[]}
 */
export function matchesOf({ posts, prompts, judged }, position) {
  return prompts.map((prompt) => {
    const { strengths, bands } = /** @type {{ strengths: Float32Array, bands: Uint8Array }} */ (judged.get(prompt.id));
    return { prompt, strength: strengths[position], band: bands[position], by: posts[position].answers[prompt.fingerprint]?.by ?? /** @type {const} */ ('model') };
  }).filter(({ band }) => band !== BAND.NONE);
}
