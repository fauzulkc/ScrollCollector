/**
 * The database: what is stored, how it is opened and how it is read. The panel and the worker both read here;
 * only the service worker writes (lib/collection/collection.js).
 *
 * One record per post holds its facts and what the model read from its text. Nothing that follows from them is
 * stored: no score, no match, no "hidden" (docs/ARCHITECTURE.md).
 */

export const DATABASE_NAME = 'scrollcollector';
const DATABASE_VERSION = 1;

/**
 * @typedef {object} Post
 * @property {number} row          its number: grows with every new post and is never used again
 * @property {string} key          identity on its site (lib/identity.js), unique
 * @property {string} [alias]      a second name, if it has one: a Facebook post with a photo is named by the photo and by its address
 * @property {string} contentKey   the same words by the same author, for finding it under another identity
 * @property {string} site         'linkedin.com', 'example.com'
 * @property {string} url          its address, '' when unknown
 * @property {string} author       '' when unknown
 * @property {string} authorUrl    '' when unknown
 * @property {string} text         at most MAXIMUM_TEXT characters
 * @property {number} at           when it was first seen, in milliseconds
 * @property {boolean} ad          the site marked it as promoted
 * @property {boolean} collected   it matched when it was seen, or later, or everything is collected; false = a possible match, or one that matched nothing and is remembered for a while
 * @property {boolean} favourite   the person's choice
 * @property {boolean} kept        the person's choice: no prompt and no ignore list hides it
 * @property {string|null} topic   the topic the person chose, null = computed
 * @property {Int8Array|null} vector   what the text means (lib/engine/vectors.js), null = the model has not read it yet
 * @property {boolean} familiar    the model knows the language of the text well enough to be sure of a match
 * @property {Record<string, Answer>} answers   second opinions, by prompt fingerprint
 */
/** @typedef {{ probability: number, by: 'browser'|'openai'|'jev', at: number }} Answer */

/**
 * The database of the extension. Chrome closes it when the disk fails, for example because it is full, and that connection
 * is good for nothing any more: whoever needs the database next opens it again.
 */
export class Database {
  /** @type {IDBDatabase|undefined} */
  connection;
  /** @type {Promise<IDBDatabase>|undefined} */
  opening;

  /**
   * Starts a transaction at once, so that transactions run in the order in which they were asked for.
   * @param {string[]} stores @param {IDBTransactionMode} mode @param {IDBTransactionOptions} [options]
   * @returns {IDBTransaction|undefined} none when the database has to be opened first
   */
  begin(stores, mode, options) {
    try {
      return this.connection?.transaction(stores, mode, options);
    } catch (error) {
      if (/** @type {Error} */ (error).name !== 'InvalidStateError') throw error;
      this.connection = undefined;
      return undefined;
    }
  }

  /** @returns {Promise<IDBDatabase>} */
  open() {
    this.opening ??= connect().then((connection) => {
      this.connection = connection;
      return connection;
    }).finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }

  close() {
    this.connection?.close();
  }
}

/** @returns {Promise<Database>} */
export async function openDatabase() {
  const database = new Database();
  await database.open();
  return database;
}

/** @returns {Promise<IDBDatabase>} */
function connect() {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    opening.onupgradeneeded = () => {
      const database = opening.result;
      const posts = database.createObjectStore('posts', { keyPath: 'row', autoIncrement: true });
      posts.createIndex('byKey', 'key', { unique: true });
      posts.createIndex('byAlias', 'alias'); // only of those that have one
      posts.createIndex('byContent', 'contentKey');
      database.createObjectStore('previews'); // row -> Blob, the small preview picture
      const removed = database.createObjectStore('removed', { keyPath: 'key' }); // { key, contentKey, at }, one for each name of a removed post
      removed.createIndex('byContent', 'contentKey');
      removed.createIndex('byTime', 'at');
      database.createObjectStore('notes'); // name -> small values, see NOTE
    };
    opening.onsuccess = () => {
      // Another context deletes or upgrades the database: let go, so that it can.
      opening.result.onversionchange = () => opening.result.close();
      resolve(opening.result);
    };
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => reject(new Error('The collection is in use by an older window of the extension.'));
  });
}

/** Names in the `notes` store. */
export const NOTE = Object.freeze({
  /** string: every vector in the database was made in this way (READING in lib/engine/engine.js) */
  MODEL: 'model',
  /** true while posts may be waiting for the model; written in the transaction that stores such posts */
  UNREAD: 'unread',
  /** { [fingerprint]: { vector: Int8Array, familiar: boolean } } what every prompt in the settings means */
  PROMPTS: 'prompts',
  /** { at, posts } written with the posts of the import from 0.11.0, in the same transaction; `at`: when its list was brought over last */
  IMPORTED: 'imported',
  /** number: when the collection was last brought within its limits */
  TIDIED: 'tidied',
  /** number: when possible matches were last brought back from a file; their days begin again with that */
  RESTORED: 'restored',
  /** number: when the person asked for posts that match nothing to be deleted; 0 when that is done */
  FORGETTING: 'forgetting',
  /** { day: 'YYYY-MM-DD', count } questions sent to a cloud service today */
  CLOUD_USE: 'cloudUse'
});

/** @template T @param {IDBRequest<T>} request @returns {Promise<T>} */
export function answerOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs `work` in one transaction and gives its result once everything is stored; if anything fails nothing is.
 * `work` may only await requests of this transaction.
 * @template T
 * @param {Database} database
 * @param {string[]} stores
 * @param {IDBTransactionMode} mode
 * @param {(transaction: IDBTransaction) => Promise<T>|T} work
 * @param {IDBTransactionOptions} [options]
 * @returns {Promise<T>}
 */
export async function transact(database, stores, mode, work, options) {
  return finish(database.begin(stores, mode, options) ?? (await database.open()).transaction(stores, mode, options), work);
}

/** @template T @param {IDBTransaction} transaction @param {(transaction: IDBTransaction) => Promise<T>|T} work @returns {Promise<T>} */
export async function finish(transaction, work) {
  const finished = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(undefined);
    transaction.onabort = () => reject(transaction.error || new Error('The change was not saved.'));
  });
  finished.catch(() => {}); // reported below, or replaced by the error that caused it
  let result;
  try {
    result = await work(transaction);
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      /* the failed request has ended it already */
    }
    throw transaction.error ?? error;
  }
  await finished;
  return result;
}

/** Every post, oldest first. @param {Database} database @returns {Promise<Post[]>} */
export function readAllPosts(database) {
  return transact(database, ['posts'], 'readonly', (transaction) => answerOf(transaction.objectStore('posts').getAll()));
}

/** Rows that readNewestFirst() asks for at once: a few hundredths of a second. */
const PORTION = 500;

/**
 * Every post, the newest first, in portions: whatever else waits for this worker gets its turn between two of them.
 * @param {Database} database
 * @returns {AsyncGenerator<Post[]>}
 */
export async function* readNewestFirst(database) {
  const newest = await transact(database, ['posts'], 'readonly', async (transaction) => Number((await answerOf(transaction.objectStore('posts').openKeyCursor(null, 'prev')))?.key ?? 0));
  for (let to = newest; to > 0; to -= PORTION) {
    const posts = await transact(database, ['posts'], 'readonly', (transaction) => answerOf(transaction.objectStore('posts').getAll(IDBKeyRange.bound(to - PORTION + 1, to))));
    yield posts.reverse();
  }
}

/**
 * Rows that follow each other as one range each. A request takes as long for a range as for one row, so a list of
 * thousands is read or deleted at once.
 * @param {number[]} rows
 * @returns {IDBKeyRange[]} from the lowest row to the highest, none twice
 */
export function rangesOf(rows) {
  /** @type {{ from: number, to: number }[]} */
  const runs = [];
  for (const row of [...new Set(rows)].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run?.to === row - 1) run.to = row;
    else runs.push({ from: row, to: row });
  }
  return runs.map(({ from, to }) => IDBKeyRange.bound(from, to));
}

/** @param {IDBTransaction} transaction @param {number[]} rows @returns {Promise<Post[]>} the posts that exist, each once, oldest first */
export async function postsAt(transaction, rows) {
  return (await Promise.all(rangesOf(rows).map((range) => answerOf(transaction.objectStore('posts').getAll(range))))).flat();
}

/** @param {Database} database @param {number[]} rows @returns {Promise<Post[]>} the posts that exist, each once, oldest first */
export function readPosts(database, rows) {
  return transact(database, ['posts'], 'readonly', (transaction) => postsAt(transaction, rows));
}

/** @param {Database} database @param {string} name one of NOTE @returns {Promise<any>} undefined when absent */
export function readNote(database, name) {
  return transact(database, ['notes'], 'readonly', (transaction) => answerOf(transaction.objectStore('notes').get(name)));
}

/** @param {Database} database @param {number} row @returns {Promise<Blob|undefined>} the preview picture of a post */
export function readPreview(database, row) {
  return transact(database, ['previews'], 'readonly', (transaction) => answerOf(transaction.objectStore('previews').get(row)));
}
