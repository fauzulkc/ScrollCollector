/**
 * What the panel shows, computed from facts. Pure.
 *
 * It happens in two steps. study() works out everything that depends on posts and settings: which prompts each post
 * matches, its topic, and where it belongs. arrange() applies what the person is looking at right now: a prompt, a
 * filter, words. Typing in the search box only repeats the second step, and when posts arrive or change, the first
 * step only looks at these.
 *
 * What runs over the whole collection counts its steps itself: `for ... of` makes an object for each of ten thousand
 * steps as long as the browser has not compiled it.
 */
import { BAND, bestBands, judgeCollection, PLACE, placeOf } from '../lib/matching/matching.js';
import { computeTopics } from '../lib/matching/topics.js';
import { foldForSearch, foldText } from '../lib/text.js';
import { siteName } from './format.js';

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
 * @property {import('../lib/matching/ignore.js').IgnoreRules} rules   settings.ignored, compiled
 */

/** @typedef {import('../lib/matching/matching.js').Judged} Judged */

/**
 * @typedef {object} Study   by position, unless it says otherwise
 * @property {PanelPost[]} posts
 * @property {ReadPrompt[]} prompts
 * @property {Map<string, { strengths: Float32Array, bands: Uint8Array }>} judged   by prompt id
 * @property {(string|null)[]} topics    topic ids: the person's, else the computed one
 * @property {string[]} places           PLACE, or 'ignored'
 * @property {string[]} authors          keys, '' = unknown
 * @property {number[]} newestFirst      positions
 * @property {Kept} kept                 what only the next study needs
 */

/**
 * @typedef {object} Kept
 * @property {import('../lib/settings/settings.js').Settings} settings
 * @property {Map<string, Judged>} judged   by fingerprint of the prompt; the columns may be longer than there are posts
 * @property {string[]} names               of the authors, by position, '' = unknown
 */

/** Hidden by an ignore list. */
export const IGNORED = 'ignored';

/** The topic filter for posts without a topic. */
export const NO_TOPIC = 'none';

/**
 * With thousands of posts and many prompts it would take a quarter of a second to work out everything whenever a post
 * arrives. So the last study is taken over, and only the posts that have changed since then are looked at.
 * @param {Facts} facts
 * @param {{ study: Study, changed: ReadonlySet<number> }} [before]   the last study, and every position whose post has changed since, or is another one. What its posts are to the prompts is corrected in place, everything else in it stays as it was.
 * @returns {Study} exactly what it is without `before`
 */
export function study(facts, before) {
  const { posts, table, prompts, knowsPrompts, settings, rules } = facts;
  const last = before?.study;
  const everywhere = posts.map((_, position) => position);
  const changed = before ? [...before.changed].filter((position) => position < posts.length).sort((one, other) => one - other) : everywhere;
  /**
   * One value for every post. When they are known, only some of them are worked out again.
   * @template T
   * @param {T[]|false|undefined} known
   * @param {(positions: number[]) => T[]} valuesAt
   * @param {number[]} [positions]
   */
  const column = (known, valuesAt, positions = changed) => {
    if (!known) return valuesAt(everywhere);
    const values = known.slice(0, posts.length);
    valuesAt(positions).forEach((value, i) => { values[positions[i]] = value; });
    return values;
  };

  const known = judgeAgain(facts, changed, last?.kept.judged ?? new Map());
  const judged = new Map(prompts.map(({ id, fingerprint }) => {
    const { strengths, bands } = /** @type {Judged} */ (known.get(fingerprint));
    return [id, { strengths, bands: bands[settings.strictness] }];
  }));

  const { hiddenTopics } = settings;
  const hasSameTopics = last && String(last.kept.settings.hiddenTopics) === String(hiddenTopics);
  const topics = column(hasSameTopics && last.topics, (positions) => {
    const computed = computeTopics(positions === everywhere ? table : table.part(positions), hiddenTopics);
    return positions.map((i, k) => posts[i].topic ?? (posts[i].isRead ? computed[k] : null));
  });

  const collecting = prompts.filter((prompt) => prompt.collects).map(({ id }) => /** @type {{ bands: Uint8Array }} */ (judged.get(id)).bands);
  // The settings decide where a post belongs, together with the prompts among them that the model has read.
  const hasSamePlaces = last?.kept.settings === settings && String(last.prompts.map(({ id }) => id)) === String(prompts.map(({ id }) => id));
  const places = column(hasSamePlaces && last.places, (positions) => {
    const best = bestBands(collecting, positions);
    return positions.map((i, k) => {
      const post = posts[i];
      const place = placeOf(post, post.isRead && knowsPrompts, best[k], collecting.length > 0 || !knowsPrompts);
      if (post.favourite || post.kept) return place;
      // An ignored topic is a guess of the model, so it never outweighs a match with the person's own words.
      return rules.reasonOf(post) || (best[k] < BAND.MATCH && rules.isIgnoredTopic(topics[i])) ? IGNORED : place;
    });
  });

  const names = column(last?.kept.names, (positions) => positions.map((i) => nameOf(posts[i])));
  // A post that is new, gone or another one can tell something about every post of its name.
  const concerned = new Set(last && [...changed.flatMap((i) => [names[i], last.kept.names[i]]), ...last.kept.names.slice(posts.length)]);
  const authors = column(last?.authors, (positions) => authorKeys(posts, names, positions), last && everywhere.filter((i) => concerned.has(names[i])));

  const hasSameOrder = last?.posts.length === posts.length && changed.every((i) => posts[i].row === last.posts[i].row && posts[i].at === last.posts[i].at);
  const newestFirst = hasSameOrder ? last.newestFirst : putInOrder(posts, last?.newestFirst ?? [], changed);
  return { posts: [...posts], prompts, judged, topics, places, authors, newestFirst, kept: { settings, judged: known, names } };
}

/**
 * Compares a prompt that is new with every post, and the others only with the posts that have changed.
 * @param {Facts} facts
 * @param {number[]} changed   positions
 * @param {ReadonlyMap<string, Judged>} known   by fingerprint; corrected in place where there is room
 * @returns {Map<string, Judged>} the same for the prompts there are now
 */
function judgeAgain({ posts, table, prompts }, changed, known) {
  const judged = judgeCollection(posts, table, prompts.filter(({ fingerprint }) => !known.has(fingerprint)));
  const others = prompts.filter(({ fingerprint }) => known.has(fingerprint));
  for (const [fingerprint, now] of judgeCollection(changed.map((i) => posts[i]), table.part(changed), others)) {
    /** @template {Float32Array|Uint8Array} Column @param {Column} column @param {Column} values @returns {Column} */
    const corrected = (column, values) => {
      const target = column.length < posts.length ? new (/** @type {new (length: number) => Column} */ (column.constructor))(posts.length + ROOM) : column;
      if (target !== column) target.set(column);
      changed.forEach((position, i) => { target[position] = values[i]; });
      return target;
    };
    const { strengths, bands: { fewer, balanced, more } } = /** @type {Judged} */ (known.get(fingerprint));
    judged.set(fingerprint, { strengths: corrected(strengths, now.strengths), bands: { fewer: corrected(fewer, now.bands.fewer), balanced: corrected(balanced, now.bands.balanced), more: corrected(more, now.bands.more) } });
  }
  return judged;
}

/** So many posts can arrive before the columns of the prompts have to grow again. */
const ROOM = 1000;

/**
 * The newest post first.
 * @param {PanelPost[]} posts
 * @param {number[]} known     positions in the order they had
 * @param {number[]} changed   positions that have another place now
 * @returns {number[]}
 */
function putInOrder(posts, known, changed) {
  const compare = (/** @type {number} */ a, /** @type {number} */ b) => posts[b].at - posts[a].at || posts[b].row - posts[a].row;
  const waiting = [...changed].sort(compare);
  const isWaiting = new Set(changed);
  const order = [];
  let next = 0;
  for (let i = 0; i < known.length; i++) {
    const position = known[i];
    if (position >= posts.length || isWaiting.has(position)) continue;
    while (next < waiting.length && compare(waiting[next], position) < 0) order.push(waiting[next++]);
    order.push(position);
  }
  return order.concat(waiting.slice(next));
}

/** One name on one site, however it is written; '' = unknown. @param {PanelPost} post */
const nameOf = (post) => (post.author ? `${post.site} ${foldText(post.author)}` : '');

/**
 * Tells people apart. Two people can have one name, so an author is their profile address; a post without one goes to
 * the only person of that name on its site, if there is exactly one.
 * @param {PanelPost[]} posts
 * @param {string[]} names       by position
 * @param {number[]} positions   every post of the names in question
 * @returns {string[]} of these posts
 */
function authorKeys(posts, names, positions) {
  /** The address of each name, '' when there are several. @type {Map<string, string>} */
  const addresses = new Map();
  positions.forEach((i) => {
    const { authorUrl } = posts[i];
    if (!names[i] || !authorUrl) return;
    const known = addresses.get(names[i]);
    if (known !== authorUrl) addresses.set(names[i], known === undefined ? authorUrl : '');
  });
  return positions.map((i) => names[i] && (posts[i].authorUrl || addresses.get(names[i]) || names[i]));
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
 * @property {string} words            every word must occur, in any order, in text, author, or name or address of the site
 * @property {'strongest'|'newest'} order   under a prompt; without one the list is always newest first
 */

/** @type {Readonly<Choices>} */
export const NO_CHOICES = Object.freeze({ prompt: null, topic: null, site: null, author: null, favourites: false, words: '', order: 'strongest' });

/** @typedef {{ value: string, count: number }} Option */

/**
 * The numbers are only counted when somebody asks for them: most of them are on one page only.
 * @typedef {object} View
 * @property {number[]} list         positions in the order they are shown
 * @property {number[]} possible     possible matches, in the same order
 * @property {number[]} earlier      collected for prompts that have changed since; only without a prompt filter
 * @property {number} all            how many posts "all" opens (no prompt, the other filters stay)
 * @property {Map<string, number>} prompts           how many posts each prompt opens
 * @property {Map<string, number>} possiblePrompts   how many possible matches stand under them
 * @property {number} favourites     how many posts the favourites filter opens
 * @property {Option[]} topics       most frequent first; every count is the length of the list the option opens
 * @property {Option[]} sites
 * @property {Option[]} authors
 * @property {number} ignored        collected posts that only an ignore list hides
 */

/** The filters a post can fail, as bits. */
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
  /** @type {Pick<View, 'list'|'possible'|'earlier'|'all'|'favourites'|'ignored'>} */
  const view = { list: [], possible: [], earlier: [], all: 0, favourites: 0, ignored: 0 };
  /** What would be in the list without one filter, by that filter. @type {Record<number, number[]>} */
  const without = { [TOPIC]: [], [SITE]: [], [AUTHOR]: [] };
  /** What no filter keeps out: a prompt lists its matches among the first, and its possible matches among both. @type {number[]} */
  const owned = [];
  /** @type {number[]} */
  const others = [];

  for (let k = 0; k < newestFirst.length; k++) {
    const i = newestFirst[k];
    const post = posts[i];
    const place = places[i];
    const failed = (choices.topic !== null && choices.topic !== (topics[i] ?? NO_TOPIC) ? TOPIC : 0)
      | (choices.site !== null && choices.site !== post.site ? SITE : 0)
      | (chosenAuthor && !chosenAuthor.has(authors[i]) ? AUTHOR : 0)
      | (choices.favourites && !post.favourite ? FAVOURITES : 0)
      | (words.length && !hasWords(post, words) ? WORDS : 0);
    if (place === IGNORED) {
      if (!failed && post.collected) view.ignored++;
      continue;
    }
    const isOwned = place === PLACE.LIST || post.collected;
    const isListed = chosen ? isOwned && chosen.bands[i] === BAND.MATCH : place === PLACE.LIST;
    if (failed) {
      if (isListed) without[failed]?.push(i);
      continue;
    }
    if (place === PLACE.LIST) view.all++;
    (isOwned ? owned : others).push(i);
    if (isListed) {
      view.list.push(i);
      if (post.favourite) view.favourites++;
    } else if (chosen ? chosen.bands[i] === BAND.POSSIBLE : place === PLACE.POSSIBLE) view.possible.push(i);
    else if (!chosen && place === PLACE.EARLIER) view.earlier.push(i);
  }
  if (chosen && choices.order === 'strongest') {
    // The sort is stable, so equally strong posts stay newest first.
    for (const positions of [view.list, view.possible]) positions.sort((a, b) => chosen.strengths[b] - chosen.strengths[a]);
  }

  /** How many of some posts are in a band, for every prompt. @param {number[]} positions @param {number} band */
  const countFor = (positions, band) => new Map(prompts.map(({ id }) => [id, countIn(/** @type {{ bands: Uint8Array }} */ (judged.get(id)).bands, positions, band)]));
  /** @type {Partial<View>} */
  const counted = {};
  return {
    ...view,
    get prompts() {
      return (counted.prompts ??= countFor(owned, BAND.MATCH));
    },
    get possiblePrompts() {
      return (counted.possiblePrompts ??= countFor([...owned, ...others], BAND.POSSIBLE));
    },
    get topics() {
      return (counted.topics ??= optionsOf([view.list, without[TOPIC]], (i) => topics[i] ?? NO_TOPIC));
    },
    get sites() {
      return (counted.sites ??= optionsOf([view.list, without[SITE]], (i) => posts[i].site));
    },
    get authors() {
      return (counted.authors ??= optionsOf([view.list, without[AUTHOR]], (i) => authors[i] || undefined));
    }
  };
}

/** @param {Uint8Array} bands @param {number[]} positions @param {number} band */
function countIn(bands, positions, band) {
  let count = 0;
  for (let i = 0; i < positions.length; i++) if (bands[positions[i]] === band) count++;
  return count;
}

/** @param {number[][]} lists   positions @param {(position: number) => string|undefined} valueOf @returns {Option[]} */
function optionsOf(lists, valueOf) {
  /** @type {Map<string, Option>} */
  const options = new Map();
  for (const positions of lists) {
    for (let i = 0; i < positions.length; i++) {
      const value = valueOf(positions[i]);
      if (value === undefined) continue;
      const option = options.get(value);
      if (option) option.count++;
      else options.set(value, { value, count: 1 });
    }
  }
  return [...options.values()].sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));
}

/**
 * What a search looks at, folded once per post, and a word that is not in it ('' = none is known): while somebody
 * types on, a post that does not have the beginning of a word is not searched for the rest of it.
 * @type {WeakMap<PanelPost, { text: string, missing: string }>}
 */
const searched = new WeakMap();

/** @param {PanelPost} post @param {string[]} words */
function hasWords(post, words) {
  let known = searched.get(post);
  if (!known) {
    known = { text: foldForSearch(`${post.author} ${siteName(post.site)} ${post.site} ${post.text}`), missing: '' };
    searched.set(post, known);
  }
  for (const word of words) if (known.missing && word.includes(known.missing)) return false;
  for (const word of words) {
    if (known.text.includes(word)) continue;
    known.missing = word;
    return false;
  }
  return true;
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
