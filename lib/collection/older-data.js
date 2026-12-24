/**
 * The data of 0.11.0 and earlier versions: brings it over, looks after the old list for a while, and deletes it.
 * What an old entry is today is in lib/collection/import-v3.js.
 *
 * The settings are written first, then every post in one transaction, together with the note that says it is done.
 * Whatever fails or is stopped before that, the next start begins again: nothing is lost and nothing is there twice.
 */
import { choicesIn, SETTINGS_KEY } from '../settings/settings.js';
import { answerOf, finish, NOTE, readNote, transact } from './database.js';
import { leftOutFromV3, listIn, postsFromV3, settingsFromV3, withoutDoubles } from './import-v3.js';
import { OLDER_LIST_DAYS } from './limits.js';

/** @typedef {import('./import-v3.js').FoundPost} FoundPost */

/** What older versions kept in chrome.storage.local, except the keys of cloud services ('secrets'): those are in use. */
const OLDER_KEYS = ['stack', 'configuration', 'metrics', 'telemetry', 'schemaVersion', 'escalationBudget', 'inFlightCount'];
const PICTURES_DATABASE = 'sc-thumbs';
const OLDER_DATABASES = [PICTURES_DATABASE, 'sc-embeddings'];
/** Milliseconds. */
const KEPT_FOR = OLDER_LIST_DAYS * 24 * 60 * 60 * 1000;

/**
 * Brings over settings, posts, and the small pictures of a trial build. The old list is only read.
 * @param {{ storage: chrome.storage.StorageArea, database: import('./database.js').Database }} to
 * @returns {Promise<{ posts: number, skipped: number }>} how many posts came over, and how many entries of the old
 *   list were too damaged to be one
 */
export async function importOlderData({ storage, database }) {
  const stored = /** @type {Record<string, any>} */ (await storage.get([SETTINGS_KEY, 'configuration', 'stack']));
  // Settings of this version are newer than anything the old one knew.
  if (!stored[SETTINGS_KEY] && (stored.configuration || stored.stack)) await storage.set({ [SETTINGS_KEY]: choicesIn(settingsFromV3(stored.configuration)) }).catch(explain);

  const now = Date.now();
  const entries = listIn(stored.stack).map((item) => postsFromV3(item, now));
  const found = entries.flat();
  const posts = await storePosts(database, found, await readPictures(found)).catch(explain);
  // The pictures have come over, and everything else in there can be worked out again. Nobody waits for it.
  deleteOlderDatabases().catch(() => {});
  return { posts, skipped: entries.filter((entry) => !entry.length).length };
}

/**
 * Looks after the old list while it is there. What the person removes from the collection leaves it as well, and what
 * the old version has collected since, because the person went back to it, comes over. In the end it is deleted.
 * @param {{ storage: chrome.storage.StorageArea, collection: import('./collection.js').Collection }} of
 * @returns {Promise<number[]>} the rows of posts that came over now
 */
export async function tendOlderData({ storage, collection }) {
  const left = /** @type {Record<string, any>} */ (await storage.get(OLDER_KEYS));
  const imported = await readNote(collection.database, NOTE.IMPORTED);
  if (!imported || !Object.keys(left).length) return [];

  const entries = listIn(left.stack).map((item) => ({ item, posts: postsFromV3(item, imported.at) }));
  const later = entries.flatMap(({ posts }) => posts).filter(({ at }) => at > imported.at).reverse();
  /** @type {(number|null)[]} */
  let rows = [];
  if (later.length) {
    rows = await collection.save(later.map(({ picture, ...post }) => post));
    await collection.setNote(NOTE.IMPORTED, { ...imported, at: Date.now() });
  } else if (Date.now() - imported.at > KEPT_FOR) {
    await eraseOlderData({ storage });
    return [];
  }

  const isRemoved = await collection.removalTest();
  const kept = entries.filter(({ posts }) => !posts.some(isRemoved));
  if (kept.length < entries.length) await storage.set({ stack: kept.map(({ item }) => item) });
  return rows.filter((row) => row !== null);
}

/** Whether the old list is still there. @param {chrome.storage.StorageArea} storage */
export const hasOlderList = async (storage) => (await storage.getBytesInUse('stack')) > 0;

/** What there was no room for in the settings. @param {chrome.storage.StorageArea} storage */
export const readLeftOut = async (storage) => leftOutFromV3((await storage.get('configuration')).configuration);

/** Deletes everything older versions left behind. @param {{ storage: chrome.storage.StorageArea }} from */
export async function eraseOlderData({ storage }) {
  const { [SETTINGS_KEY]: settings } = await storage.get(SETTINGS_KEY);
  // While the old settings could not be brought over, they are the only ones.
  await storage.remove(settings ? OLDER_KEYS : OLDER_KEYS.filter((key) => key !== 'configuration'));
  await deleteOlderDatabases();
}

const deleteOlderDatabases = () => Promise.all(OLDER_DATABASES.map((name) => answerOf(indexedDB.deleteDatabase(name))));

/**
 * Chrome has many words for a full disk, and that is the one reason a person can do something about.
 * @param {Error} error
 * @returns {never}
 */
function explain(error) {
  const isAboutTheDisk = error instanceof DOMException || error.message.startsWith('IO error');
  throw isAboutTheDisk ? new Error('There may not be enough free space on this computer.', { cause: error }) : error;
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
