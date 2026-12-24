/**
 * Brings over what 0.11.0 and earlier versions stored: settings, posts, and the small pictures of a trial build.
 *
 * The old data is only read. The settings are written first, then every post in one transaction, together with the
 * note that says it is done. Whatever fails or is stopped before that, the next start begins again: nothing is lost
 * and nothing is there twice.
 *
 * Left behind on purpose is what the old version worked out by itself and this one works out again: scores, matches,
 * topics and hidden marks of posts, topics it invented, its longer wording of a prompt, counters. And its corrected
 * name of an author, which was often somebody else's.
 */
import { cleanUrl, contentKeyOf, identityOfPage, identityOfUrl, isSamePost, isSameText, isWeakKey } from '../identity.js';
import { TOPICS } from '../matching/topics.js';
import { choicesIn, CLOUD_PROVIDERS, readSettings, serviceAddress, SETTINGS_KEY } from '../settings/settings.js';
import { normalizeHost, siteOf } from '../sites.js';
import { asText, foldText, hashText, shorten } from '../text.js';
import { answerOf, finish, NOTE, transact } from './database.js';
import { LONGEST_NAME } from './limits.js';

/** @typedef {import('./database.js').Post} Post */
/** @typedef {import('../settings/settings.js').Settings} Settings */
/** @typedef {Omit<Post, 'row'> & { row?: number, picture?: string }} FoundPost   `picture`: the name of its small picture */

/**
 * The old list stays for a while, in case something turns out to be missing. From the version after 0.12 on,
 * worker/tidy.js will call eraseOlderData() once NOTE.IMPORTED is 30 days old.
 */
const BACKUP_KEY = 'stackBackupV3';
/** What older versions kept in chrome.storage.local, except the keys of cloud services ('secrets'): those are in use. */
const OLDER_KEYS = [BACKUP_KEY, 'stack', 'configuration', 'metrics', 'telemetry', 'schemaVersion', 'escalationBudget', 'inFlightCount'];
const PICTURES_DATABASE = 'sc-thumbs';
const OLDER_DATABASES = [PICTURES_DATABASE, 'sc-embeddings'];

/** An entry among the topics that only listed promoted posts. */
const ADS = 'Ads';

/** The texts 0.11.0 gave the topics, in the order of TOPICS. Any other text was written by the person. */
const GIVEN_TEXTS = [
  'Identify posts related to health, medicine, doctors, hospitals, fitness, wellness, or nutrition.',
  'Identify posts related to job postings, career opportunities, hiring, recruitment, resumes, or interviews.',
  'Identify posts related to government, elections, political parties, public policy, or legislation.',
  'Identify posts related to software, technology, programming, developer tools, artificial intelligence, or machine learning.',
  'Identify posts related to weather forecasts, storms, climate, temperatures, sunny, rain, or snow.',
  'Identify advertisements, sponsored content, products for sale, or promotional codes.',
  'Identify breaking news updates, media reports, journalism, headlines, or press coverage.',
  'Identify posts related to movies, television, music, concerts, gaming, or celebrity culture.',
  'Identify giveaways, special offers, discounts, brand campaigns, or sales promotions.',
  'Identify personal viewpoints, personal updates, opinions, thoughts, or editorial reflections.',
  'Identify project showcases, personal portfolios, designs, case studies, or displays of professional work.',
  'Identify product launches, demonstrations, features, release highlights, or new tools.',
  'Identify posts related to immigration processes, visas, passports, citizenship, or green cards.',
  'Identify posts related to relocation, moving to another region or country, expats, or emigration.',
  'Identify posts related to academic studies, university, learning resources, college courses, or scholarships.',
  'Identify news about international events, global affairs, foreign relations, or world news.',
  'Identify posts related to athletic sports, games, leagues, matches, players, championships, or coaches.',
  'Identify posts related to upcoming events, conferences, webinars, meetups, festivals, or workshops.',
  'Identify references to blog articles, long-form posts, reading materials, or updates for written sites.',
  'Identify video logs, YouTube clips, vlog updates, or video content updates.',
  'Identify posts related to cultural heritage, traditions, societal customs, art, or historical celebrations.',
  'Identify posts related to non-governmental organizations, charities, volunteering, non-profits, or donations.',
  'Identify posts related to policy changes, company guidelines, compliance rules, or regulatory frameworks.',
  'Identify software releases, product versions, changelogs, updates, or patch notes.',
  'Identify posts related to historical events, ancient civilizations, timelines, archives, or heritage.'
];

/**
 * What older versions wrote around the words of a post, by site. Only the first that fits is taken off, because the
 * words themselves can contain such a line. Before 0.10 a name could be several lines long.
 * @type {Record<string, RegExp[]>}
 */
const AROUND_THE_WORDS = {
  'linkedin.com': [/^Post by: (?<name>[^]*?)\n\n/, /^Job posting:\n/],
  'x.com': [/^Tweet by: (?<name>.*)\n\n/],
  'facebook.com': [/^Post by: (?<name>[^]*?)\n\n/, /\n+Author: (?:Facebook Reel|(?<name>.*))$/],
  'youtube.com': [/^Comment by (?<name>.*):\n/, /\n(?:Channel: (?<name>.*)|Info: )[^]*$/]
};

/** A post that another LinkedIn post shares. */
const SHARED = /(^|\n\n)Reshared (?:from (.*)|post):\n([^]*)$/;

/** Such an entry was made before 0.10. When two posts had the same address, the later one was written below the first. */
const OLDEST_ENTRY = /^item_/;
const NEXT_POST = /\n\n(?=(?:Post|Tweet) by: )/;

/** The address of a whole feed. Before 0.10 a post without an address of its own could get that of the page. */
const FEED = /^https?:\/\/[^/]+\/(?:feed|jobs)?$/;

/**
 * @param {{ storage: chrome.storage.StorageArea, database: import('./database.js').Database }} to
 * @returns {Promise<{ posts: number, skipped: number }>} how many posts came over, and how many entries of the old
 *   list were too damaged to be one
 */
export async function importOlderData({ storage, database }) {
  const stored = /** @type {Record<string, any>} */ (await storage.get([SETTINGS_KEY, 'configuration', 'stack', BACKUP_KEY]));
  // The list has its second name when the database was lost after an import.
  const list = stored.stack?.length ? stored.stack : stored[BACKUP_KEY];
  // Settings of this version are newer than anything the old one knew.
  if (!stored[SETTINGS_KEY] && (stored.configuration || list)) await storage.set({ [SETTINGS_KEY]: choicesIn(settingsFromV3(stored.configuration)) }).catch(explain);

  const now = Date.now();
  const entries = listIn(list).map((item) => postsFromV3(item, now));
  const found = entries.flat();
  const posts = await storePosts(database, found, await readPictures(found)).catch(explain);
  if (stored.stack?.length) await setAside(storage, stored.stack);
  return { posts, skipped: entries.filter((entry) => !entry.length).length };
}

/**
 * Chrome has many words for a full disk, and that is the one reason a person can do something about.
 * @param {Error} error
 * @returns {never}
 */
function explain(error) {
  const isAboutTheDisk = error instanceof DOMException || error.message.startsWith('IO error');
  throw isAboutTheDisk ? new Error('There may not be enough free space on this computer.', { cause: error }) : error;
}

/** Deletes everything older versions left behind. @param {{ storage: chrome.storage.StorageArea }} from */
export async function eraseOlderData({ storage }) {
  const { [SETTINGS_KEY]: settings } = await storage.get(SETTINGS_KEY);
  // While the old settings could not be brought over, they are the only ones.
  await storage.remove(settings ? OLDER_KEYS : OLDER_KEYS.filter((key) => key !== 'configuration'));
  await Promise.all(OLDER_DATABASES.map((name) => answerOf(indexedDB.deleteDatabase(name))));
}

/**
 * Stores all posts and the note that says so, or nothing.
 * @param {import('./database.js').Database} database
 * @param {FoundPost[]} found   newest first, like the old list
 * @param {Map<string|undefined, Blob>} pictures
 * @returns {Promise<number>} how many posts were added
 */
function storePosts(database, found, pictures) {
  return transact(database, ['posts', 'previews', 'notes'], 'readwrite', async (transaction) => {
    const posts = transaction.objectStore('posts');
    // Some are there already when an earlier try failed and the person brought posts back from a file since then.
    const earlier = await answerOf(posts.getAll());
    const all = withoutDoubles([...earlier, ...found]);
    posts.clear();
    for (const { picture, ...post } of all) {
      const stored = posts.put(post);
      const preview = pictures.get(picture);
      if (preview) transaction.objectStore('previews').put(preview, await answerOf(stored));
    }
    const count = await answerOf(posts.count());
    if (count !== all.length) throw new Error(`Only ${count} of ${all.length} posts could be stored.`);
    const added = all.length - earlier.length;
    const notes = transaction.objectStore('notes');
    if (added) notes.put(true, NOTE.UNREAD);
    notes.put({ at: Date.now(), posts: added }, NOTE.IMPORTED);
    return added;
  });
}

/** @param {chrome.storage.StorageArea} storage @param {unknown[]} list */
async function setAside(storage, list) {
  try {
    await storage.set({ [BACKUP_KEY]: list });
    await storage.remove('stack');
  } catch (error) {
    // The posts are stored, so this is not a failed import. The list just keeps its name.
    console.warn('[ScrollCollector] the old list could not be renamed', error);
  }
}

/**
 * The small pictures of a trial build. They are an extra: when they cannot be read, the posts come without them.
 * @param {FoundPost[]} posts
 * @returns {Promise<Map<string|undefined, Blob>>} by name
 */
async function readPictures(posts) {
  const pictures = new Map();
  const names = posts.flatMap(({ picture }) => picture ?? []);
  if (!names.length) return pictures;
  try {
    const database = await answerOf(indexedDB.open(PICTURES_DATABASE));
    await finish(database.transaction(['thumbs'], 'readonly'), async (transaction) => {
      for (const name of names) {
        const picture = await answerOf(transaction.objectStore('thumbs').get(name));
        if (picture) pictures.set(name, new Blob([picture.buf], { type: picture.type }));
      }
    }).finally(() => database.close());
  } catch (error) {
    console.warn('[ScrollCollector] the pictures of the last version could not be read', error);
  }
  return pictures;
}

/**
 * @param {any} configuration   as 0.11.0 or an earlier version stored it
 * @returns {Settings}
 */
export function settingsFromV3(configuration) {
  const tags = objectsIn(configuration?.trackedTags).filter(({ label }) => typeof label === 'string' && label.trim());
  const sites = objectsIn(configuration?.sites);
  /** The first entry of a site decided. @type {Map<string, boolean>} */
  const switches = new Map();
  for (const { domain, isEnabled } of sites) {
    const host = normalizeHost(domain);
    if (!switches.has(host)) switches.set(host, isEnabled !== false);
  }

  return readSettings({
    hasStarted: true,
    hasNews: true,
    paused: configuration?.isTrackingPaused,
    prompts: promptsFromV3(configuration, tags),
    strictness: { strict: 'fewer', balanced: 'balanced', lenient: 'more' }[String(configuration?.intelligence?.gate?.strictness)],
    sites: [...switches].map(([host, enabled]) => ({ host, enabled })),
    everySite: sites.some(({ domain, isEnabled }) => domain === '*' && isEnabled === true),
    ignored: {
      words: configuration?.ignoredKeywords,
      // A link covers everything below it now. It used to be this one address, and nobody meant a whole feed.
      links: listIn(configuration?.ignoredLinks).filter((link) => !FEED.test(cleanUrl(link))),
      sites: listIn(configuration?.ignoredDomains).map(normalizeHost),
      topics: listIn(configuration?.ignoredTags).map((label) => topicNamed(label)?.id)
    },
    hiddenTopics: hiddenTopicsFromV3(tags),
    secondOpinion: secondOpinionFromV3(configuration?.intelligence)
  });
}

/**
 * The person's own prompts, then the topics they had described in other words. Those never decided what is collected.
 * @param {any} configuration
 * @param {any[]} tags
 */
function promptsFromV3(configuration, tags) {
  // The first prompt had one switch: on meant that it collects.
  const prompts = [{ id: 'main', name: '', text: configuration?.matchPrompt, enabled: configuration?.isMatchPromptEnabled === true, collects: true }];
  const describedTopics = [];
  for (const { id, label, prompt, isEnabled, isLens, collects, isDynamic } of tags) {
    const topic = topicNamed(label);
    const enabled = isEnabled !== false;
    if (isLens === true || (!topic && !isDynamic && label !== ADS)) {
      // Before 0.11.0, which marks them with isLens, the person's own tags only sorted.
      prompts.push({ id, name: label, text: foldText(prompt) ? prompt : label, enabled, collects: isLens === true && collects !== false });
    } else if (topic && foldText(prompt) !== foldText(GIVEN_TEXTS[TOPICS.indexOf(topic)])) {
      describedTopics.push({ id, name: label, text: prompt, enabled, collects: false });
    }
  }
  return [...prompts, ...describedTopics];
}

/**
 * The topics the person switched off or took out of the list.
 * @param {any[]} tags
 */
function hiddenTopicsFromV3(tags) {
  // Whoever began with one of the first versions still has their ten topics, under the same ids, and took nothing out.
  const hasFirstTopics = tags.some(({ id, label }) => TOPICS.some((topic) => topic.id === id && topic.name !== label));
  const isOutByChoice = tags.length > 0 && !hasFirstTopics;
  return TOPICS.filter((topic) => {
    const tag = tags.find(({ label, isLens }) => topicNamed(label) === topic && isLens !== true);
    return tag ? tag.isEnabled === false : isOutByChoice;
  }).map(({ id }) => id);
}

/** @param {any} intelligence */
function secondOpinionFromV3(intelligence) {
  const { escalation, providers } = intelligence ?? {};
  const chosen = escalation?.provider;
  const service = CLOUD_PROVIDERS.includes(chosen) ? providers?.[chosen] : undefined;
  // An address this version does not accept must not be replaced by the public one behind the person's back.
  const isOn = service?.enabled === true && (!service.baseUrl || serviceAddress(service.baseUrl) !== '');
  return {
    browser: chosen !== 'none' && providers?.nano?.enabled !== false,
    cloud: isOn ? chosen : 'none',
    sendAuthor: escalation?.sendAuthor,
    perDay: escalation?.perDay,
    openai: { address: providers?.openai?.baseUrl, model: providers?.openai?.model },
    jev: { address: providers?.jev?.baseUrl, model: providers?.jev?.model }
  };
}

/**
 * @param {any} item   an entry of the old list
 * @param {number} now   the time of an entry that has none
 * @returns {FoundPost[]} nothing when there are no words in it
 */
export function postsFromV3(item, now) {
  const stored = typeof item?.textSnippet === 'string' ? item.textSnippet.trim() : '';
  if (!stored) return [];
  const site = siteOf(item.sourcePlatform);
  const parts = OLDEST_ENTRY.test(item.id) ? separated(stored, site) : [unwrapped(stored, site)];
  const isAlone = parts.length === 1;
  // Posts of several people: the address and the ad mark belong to one of them, nobody knows to whom.
  const isMixed = parts.some(({ name }) => name !== parts[0].name);
  const isChosen = item.matchInfo?.manual === true || item.decision?.provider === 'manual';

  return parts.map(({ words, name }) => {
    const text = shorten(words);
    const author = (isAlone && nameIn(item.authorName)) || name;
    const { key, url } = (isAlone && identityFromV3(item)) || { key: keyOfWords(text, author), url: isMixed ? '' : item.sourceUrl };
    return {
      key,
      contentKey: contentKeyOf(text, author),
      site,
      url: cleanUrl(url),
      author,
      authorUrl: isMixed ? '' : cleanUrl(item.authorUrl),
      text,
      at: Number.isFinite(item.timestamp) ? item.timestamp : now,
      ad: !isMixed && (item.isAd === true || item.assignedTag === ADS),
      collected: true,
      favourite: item.isFavorite === true || item.isPinned === true,
      kept: isChosen,
      topic: (isChosen && topicNamed(item.assignedTag)?.id) || null,
      vector: null,
      familiar: false,
      answers: {},
      picture: item.thumb?.key
    };
  });
}

/** Names a post that has no address by all its words: two that only begin alike both have to come over. @param {string} text @param {string} author */
const keyOfWords = (text, author) => `t:${hashText(`${author}\n${text}`)}`;

/**
 * 0.11.0 gave a post the key it has today. Before 0.10 there was only an address; that of a company or a person names
 * no post.
 * @param {any} item
 * @returns {import('../identity.js').Identity|null}
 */
function identityFromV3({ postKey, sourceUrl }) {
  const key = typeof postKey === 'string' ? postKey : '';
  if (key.startsWith('url:')) return identityOfPage(key.slice('url:'.length));
  return key && !key.startsWith('h:') ? { key, url: sourceUrl } : identityOfUrl(sourceUrl);
}

/**
 * The posts in an entry made before 0.10.
 * @param {string} stored
 * @param {string} site
 */
function separated(stored, site) {
  /** @type {ReturnType<typeof unwrapped>[]} */
  const parts = [];
  for (const part of stored.split(NEXT_POST).map((text) => unwrapped(text, site)).sort((a, b) => b.words.length - a.words.length)) {
    // The same post was often added again: unfolded, or because its author had more followers by then.
    if (!parts.some(({ words, name }) => name === part.name && words.startsWith(part.words))) parts.push(part);
  }
  return parts;
}

/**
 * The words alone, and the author's name when it stood around them.
 * @param {string} text
 * @param {string} site
 */
function unwrapped(text, site) {
  let words = text;
  let name = '';
  for (const pattern of AROUND_THE_WORDS[site] ?? []) {
    const around = pattern.exec(text);
    if (!around) continue;
    words = text.replace(pattern, '');
    name = nameIn(around.groups?.name).replace(/ (?:\(.*|@\w+)$/, ''); // "Name (job title)", "Name @account"
    break;
  }
  // The words of somebody else become a quote, as the page reader writes it.
  if (site === 'linkedin.com') words = words.replace(SHARED, (_, before, sharedName, sharedWords) => `${before}“${sharedWords}”${sharedName ? ` (${sharedName})` : ''}`);
  return { words, name };
}

/**
 * Every post once. One post can be in the list under its number and under a weaker key, or under two numbers.
 * @param {FoundPost[]} posts   the ones to trust more first: the newest
 * @returns {FoundPost[]} oldest first
 */
export function withoutDoubles(posts) {
  /** @type {Map<string, FoundPost>} */
  const byKey = new Map();
  /** @type {Map<string, FoundPost[]>} */
  const byWords = new Map();
  // The better keys first, so that a post keeps the best one it has.
  for (const post of [...posts].sort((a, b) => Number(isWeakKey(a.key)) - Number(isWeakKey(b.key)))) {
    // Before 0.10 a post could get the address of another one, for example of the one it shares: its words name it then.
    const { author } = byKey.get(post.key) ?? post;
    const key = author && post.author && author !== post.author ? keyOfWords(post.text, post.author) : post.key;
    const alike = byWords.get(post.contentKey) ?? [];
    const double = byKey.get(key) ?? alike.find((other) => isSamePost(other.key, key) && isSameText(other.text, post.text));
    const kept = double ? Object.assign(double, together(double, post)) : { ...post, key };
    byKey.set(key, kept);
    byWords.set(post.contentKey, [...alike, kept]);
  }
  return [...new Set(byKey.values())].reverse().sort((a, b) => a.at - b.at);
}

/**
 * One post from two entries of it.
 * @param {FoundPost} post   the one whose key and address stay
 * @param {FoundPost} other
 * @returns {FoundPost}
 */
function together(post, other) {
  // What was read from the words stays with them.
  const { text, vector, familiar, answers } = other.text.length > post.text.length ? other : post;
  const author = post.author || other.author;
  return {
    ...other,
    ...post,
    text,
    vector,
    familiar,
    answers,
    author,
    contentKey: contentKeyOf(text, author),
    url: post.url || other.url,
    authorUrl: post.authorUrl || other.authorUrl,
    at: Math.min(post.at, other.at),
    ad: post.ad || other.ad,
    favourite: post.favourite || other.favourite,
    kept: post.kept || other.kept,
    topic: post.topic ?? other.topic,
    picture: post.picture ?? other.picture
  };
}

/** @param {any} label */
const topicNamed = (label) => TOPICS.find(({ name }) => foldText(name) === foldText(label));

/** The first line of a name. @param {unknown} value */
const nameIn = (value) => (typeof value === 'string' ? asText(value.trim().split('\n')[0], LONGEST_NAME) : '');

/** @param {unknown} value @returns {any[]} */
const listIn = (value) => (Array.isArray(value) ? value : []);

/** Older versions stored damaged entries sometimes. @param {unknown} value @returns {any[]} */
const objectsIn = (value) => listIn(value).filter((entry) => entry && typeof entry === 'object');
