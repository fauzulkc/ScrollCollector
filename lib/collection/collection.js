/**
 * Every write to the collection. Used by the service worker only.
 *
 * A write touches the posts it is about and nothing else, in one transaction: saving eight posts costs the same with
 * ten posts in the collection as with ten thousand, and a failure leaves everything as it was.
 */
import { answerOf, NOTE, transact } from './database.js';
import { cleanUrl, contentKeyOf, isSamePost, isWeakKey } from '../identity.js';
import { asText } from '../settings/settings.js';
import { shorten } from '../text.js';

/** @typedef {import('./database.js').Post} Post */
/** @typedef {Omit<Post, 'row'>} NewPost */
/** @typedef {{ post: Post, preview: Blob|undefined }} RemovedPost */
/** @typedef {{ key: string, contentKey: string }} Sighting */

/** Removed posts that are remembered, by their keys; the oldest are forgotten first. */
export const MAXIMUM_REMOVED = 5000;

/** Every letter of a Bengali or Chinese title takes nine characters in an address. */
const LONGEST_ADDRESS = 2000;
const LONGEST_KEY = LONGEST_ADDRESS + 'u:'.length;
const LONGEST_NAME = 200;

/**
 * A page first shows the beginning of a long post. Its text replaces the stored one when it is this much longer;
 * a counter or a "see more" that slipped in does not make it a new text. Nor do the words around it on a page of
 * another site that shows the post.
 */
const LEAST_GROWTH = 20;
/** @param {{ text: string, site?: string }} stored @param {{ text: string, site?: string }} seen */
export const hasGrown = (stored, seen) => stored.site === seen.site && seen.text.length >= stored.text.length + LEAST_GROWTH;

/**
 * A post to be stored, from what a page or a file says about it. Neither is trusted: every field is checked and cut.
 * @param {any} seen
 * @param {string} site
 * @returns {NewPost|null} null when it has no words or no key
 */
export function newPost(seen, site) {
  const text = typeof seen?.text === 'string' ? shorten(seen.text.trim()) : '';
  if (!text || typeof seen.key !== 'string' || !seen.key || seen.key.length > LONGEST_KEY) return null;
  const author = asText(seen.author, LONGEST_NAME);
  return {
    key: seen.key,
    contentKey: contentKeyOf(text, author),
    site,
    url: addressIn(seen.url),
    author,
    authorUrl: addressIn(seen.authorUrl),
    text,
    at: Date.now(),
    ad: seen.ad === true,
    collected: false,
    favourite: false,
    kept: false,
    topic: null,
    vector: null,
    familiar: false,
    answers: {}
  };
}

/** The part behind # may lead to one reply of a page. @param {unknown} value @returns {string} '' when it cannot be opened */
function addressIn(value) {
  const address = cleanUrl(String(value));
  const url = address && address + new URL(String(value)).hash;
  return url.length > LONGEST_ADDRESS ? '' : url;
}

export class Collection {
  /** @param {IDBDatabase} database */
  constructor(database) {
    this.database = database;
  }

  /**
   * What is known about posts that a page shows.
   * @param {Sighting[]} sightings
   * @returns {Promise<{ stored: Post|undefined, removed: boolean }[]>}
   */
  look(sightings) {
    return transact(this.database, ['posts', 'removed'], 'readonly', (transaction) => Promise.all(sightings.map(async (sighting) => ({
      stored: await findPost(transaction, sighting),
      removed: (await findRemoval(transaction, sighting)) !== undefined
    }))));
  }

  /**
   * Stores posts. One that turns out to be stored already is completed instead, never doubled: a longer text replaces
   * a shorter one, a missing author or address is filled in, and a match makes an uncollected post a collected one.
   * One that was removed stays away, also when that happened a moment ago.
   * @param {NewPost[]} seen
   * @param {{ evenRemoved?: boolean }} [options]   the person brings them back from a file
   * @returns {Promise<(number|null)[]>} their rows, in the same order; null = it was removed
   */
  save(seen, { evenRemoved = false } = {}) {
    return transact(this.database, ['posts', 'removed', 'notes'], 'readwrite', async (transaction) => {
      const posts = transaction.objectStore('posts');
      const rows = [];
      for (const post of seen) {
        const removal = await findRemoval(transaction, post);
        if (removal && evenRemoved) transaction.objectStore('removed').delete(removal.key);
        else if (removal) {
          rows.push(null);
          continue;
        }
        const stored = await findPost(transaction, post);
        rows.push(Number(await answerOf(stored ? posts.put(completed(stored, post)) : posts.add(post))));
      }
      if (seen.some((post) => !post.vector)) transaction.objectStore('notes').put(true, NOTE.UNREAD);
      return rows;
    });
  }

  /**
   * Changes stored posts.
   * @param {number[]} rows
   * @param {(post: Post) => Partial<Post>} change   the fields that change
   * @returns {Promise<number[]>} the rows that exist
   */
  change(rows, change) {
    return transact(this.database, ['posts'], 'readwrite', async (transaction) => {
      const store = transaction.objectStore('posts');
      const changed = [];
      for (const row of rows) {
        const post = await answerOf(store.get(row));
        if (!post) continue;
        store.put({ ...post, ...change(post) });
        changed.push(row);
      }
      return changed;
    });
  }

  /**
   * Removes posts and remembers their keys, so that a page that still shows them does not bring them back.
   * @param {number[]} rows
   * @returns {Promise<RemovedPost[]>} what restore() needs to take it back
   */
  remove(rows) {
    return transact(this.database, ['posts', 'previews', 'removed'], 'readwrite', async (transaction) => {
      const at = Date.now();
      const removed = [];
      for (const row of rows) {
        const post = await answerOf(transaction.objectStore('posts').get(row));
        if (!post) continue;
        removed.push({ post, preview: await answerOf(transaction.objectStore('previews').get(row)) });
        transaction.objectStore('removed').put({ key: post.key, contentKey: post.contentKey, at });
        deletePost(transaction, row);
      }
      await forgetOldest(transaction.objectStore('removed'), MAXIMUM_REMOVED);
      return removed;
    });
  }

  /** Takes back a remove(). @param {RemovedPost[]} removed @returns {Promise<number[]>} */
  restore(removed) {
    return transact(this.database, ['posts', 'previews', 'removed', 'notes'], 'readwrite', async (transaction) => {
      const rows = [];
      for (const { post, preview } of removed) {
        transaction.objectStore('removed').delete(post.key);
        if (await answerOf(transaction.objectStore('posts').index('byKey').getKey(post.key))) continue;
        transaction.objectStore('posts').put(post);
        if (!post.vector) transaction.objectStore('notes').put(true, NOTE.UNREAD);
        if (preview) transaction.objectStore('previews').put(preview, post.row);
        rows.push(post.row);
      }
      return rows;
    });
  }

  /** @returns {Promise<number>} how many posts are stored */
  count() {
    return transact(this.database, ['posts'], 'readonly', (transaction) => answerOf(transaction.objectStore('posts').count()));
  }

  /**
   * Deletes posts without remembering them: they make room for newer ones. One the person has just marked stays.
   * @param {number[]} rows
   * @returns {Promise<number[]>} the rows that are gone
   */
  drop(rows) {
    return transact(this.database, ['posts', 'previews'], 'readwrite', async (transaction) => {
      const dropped = [];
      for (const row of rows) {
        const post = await answerOf(transaction.objectStore('posts').get(row));
        if (!post || post.favourite || post.kept) continue;
        deletePost(transaction, row);
        dropped.push(row);
      }
      return dropped;
    });
  }

  /** Empties the collection: posts, pictures, second opinions and the keys of removed posts. */
  erase() {
    return transact(this.database, ['posts', 'previews', 'removed'], 'readwrite', (transaction) => {
      for (const name of transaction.objectStoreNames) transaction.objectStore(name).clear();
    });
  }

  /**
   * Prepares the database for this model file. Vectors of another model mean nothing to it: they are taken out, and
   * the posts are read again in the background.
   * @param {string} model   sha256 of the model file
   * @returns {Promise<boolean>} whether posts may be waiting to be read
   */
  useModel(model) {
    return transact(this.database, ['posts', 'notes'], 'readwrite', async (transaction) => {
      const notes = transaction.objectStore('notes');
      if ((await answerOf(notes.get(NOTE.MODEL))) === model) return (await answerOf(notes.get(NOTE.UNREAD))) === true;
      const posts = transaction.objectStore('posts');
      for (const post of await answerOf(posts.getAll())) if (post.vector) posts.put({ ...post, vector: null });
      notes.put(model, NOTE.MODEL);
      notes.delete(NOTE.PROMPTS);
      notes.put(true, NOTE.UNREAD);
      return true;
    });
  }

  /**
   * Posts the model has not read, newest first. When there are none, that is noted, and the next start need not look.
   * @returns {Promise<Post[]>}
   */
  unread() {
    return transact(this.database, ['posts', 'notes'], 'readwrite', async (transaction) => {
      const posts = await answerOf(transaction.objectStore('posts').getAll());
      const waiting = posts.filter((post) => !post.vector).reverse();
      if (!waiting.length) transaction.objectStore('notes').delete(NOTE.UNREAD);
      return waiting;
    });
  }

  /** @param {number} row @param {Blob} preview @returns {Promise<boolean>} false when the post is gone */
  setPreview(row, preview) {
    return transact(this.database, ['posts', 'previews'], 'readwrite', async (transaction) => {
      if ((await answerOf(transaction.objectStore('posts').getKey(row))) === undefined) return false;
      transaction.objectStore('previews').put(preview, row);
      return true;
    });
  }

  /** @param {string} name one of NOTE @param {unknown} value */
  setNote(name, value) {
    return transact(this.database, ['notes'], 'readwrite', (transaction) => {
      transaction.objectStore('notes').put(value, name);
    });
  }
}

/** The stored post a sighting shows. @param {IDBTransaction} transaction @param {Sighting} sighting @returns {Promise<Post|undefined>} */
function findPost(transaction, sighting) {
  const posts = transaction.objectStore('posts');
  return find(posts.index('byKey'), posts.index('byContent'), sighting);
}

/** What is remembered of the post a sighting shows when it was removed. @param {IDBTransaction} transaction @param {Sighting} sighting @returns {Promise<Sighting|undefined>} */
function findRemoval(transaction, sighting) {
  const removed = transaction.objectStore('removed');
  return find(removed, removed.index('byContent'), sighting);
}

/**
 * The entry with this key, or with the same words of the same author under a weaker key.
 * @param {IDBObjectStore|IDBIndex} byKey
 * @param {IDBIndex} byContent
 * @param {Sighting} sighting
 */
async function find(byKey, byContent, { key, contentKey }) {
  const same = await answerOf(byKey.get(key));
  if (same) return same;
  const alike = await answerOf(byContent.getAll(contentKey));
  return alike.find((entry) => isSamePost(entry.key, key));
}

/** A stored post with what a new sighting, or a file of the person, adds. @param {Post} stored @param {NewPost} seen @returns {Post} */
function completed(stored, seen) {
  const better = isWeakKey(stored.key) && !isWeakKey(seen.key);
  // Everything that was read from the old words goes with them.
  const { text, vector, familiar, answers } = hasGrown(stored, seen) ? seen : stored;
  const author = stored.author || seen.author;
  return {
    ...stored,
    key: better ? seen.key : stored.key,
    contentKey: contentKeyOf(text, author),
    url: (better && seen.url) || stored.url || seen.url,
    author,
    authorUrl: stored.authorUrl || seen.authorUrl,
    text,
    at: Math.min(stored.at, seen.at),
    ad: stored.ad || seen.ad,
    collected: stored.collected || seen.collected,
    favourite: stored.favourite || seen.favourite,
    kept: stored.kept || seen.kept,
    topic: stored.topic ?? seen.topic,
    vector,
    familiar,
    answers
  };
}

/** @param {IDBTransaction} transaction @param {number} row */
function deletePost(transaction, row) {
  transaction.objectStore('posts').delete(row);
  transaction.objectStore('previews').delete(row);
}

/** Keeps the newest entries of a store with a `byTime` index. @param {IDBObjectStore} store @param {number} most */
async function forgetOldest(store, most) {
  const excess = (await answerOf(store.count())) - most;
  if (excess <= 0) return;
  for (const key of await answerOf(store.index('byTime').getAllKeys(null, excess))) store.delete(key);
}
