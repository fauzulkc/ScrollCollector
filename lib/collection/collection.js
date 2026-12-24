/**
 * Every write to the collection. Used by the service worker only.
 *
 * A write touches the posts it is about and nothing else, in one transaction: saving eight posts costs the same with
 * ten posts in the collection as with ten thousand, and a failure leaves everything as it was.
 */
import { answerOf, NOTE, transact } from './database.js';
import { isSamePost, isWeakKey } from '../identity.js';

/** @typedef {import('./database.js').Post} Post */
/** @typedef {Omit<Post, 'row'>} NewPost */
/** @typedef {{ post: Post, preview: Blob|undefined }} RemovedPost */

/** Keys of removed posts that are remembered; the oldest are forgotten first. */
export const MAXIMUM_REMOVED = 5000;

/**
 * A page first shows the beginning of a long post. Its text replaces the stored one when it is this much longer;
 * a counter or a "see more" that slipped in does not make it a new text.
 */
const LEAST_GROWTH = 20;
/** @param {{ text: string }} stored @param {{ text: string }} seen */
export const hasGrown = (stored, seen) => seen.text.length >= stored.text.length + LEAST_GROWTH;

export class Collection {
  /** @param {IDBDatabase} database */
  constructor(database) {
    this.database = database;
  }

  /**
   * What is known about posts that a page shows.
   * @param {{ key: string, contentKey: string }[]} sightings
   * @returns {Promise<{ stored: Post|undefined, removed: boolean }[]>}
   */
  look(sightings) {
    return transact(this.database, ['posts', 'removed'], 'readonly', (transaction) => Promise.all(sightings.map(async (sighting) => ({
      stored: await findPost(transaction, sighting),
      removed: (await answerOf(transaction.objectStore('removed').getKey(sighting.key))) !== undefined
    }))));
  }

  /**
   * Stores posts. One that turns out to be stored already is completed instead, never doubled: a longer text replaces
   * a shorter one, a missing author or address is filled in, and a match makes an uncollected post a collected one.
   * @param {NewPost[]} seen
   * @returns {Promise<number[]>} their rows, in the same order
   */
  save(seen) {
    return transact(this.database, ['posts', 'notes'], 'readwrite', async (transaction) => {
      const posts = transaction.objectStore('posts');
      const rows = [];
      for (const post of seen) {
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
        transaction.objectStore('removed').put({ key: post.key, at });
        deletePost(transaction, row);
      }
      await forgetOldest(transaction.objectStore('removed'), MAXIMUM_REMOVED);
      return removed;
    });
  }

  /** Takes back a remove(). @param {RemovedPost[]} removed @returns {Promise<number[]>} */
  restore(removed) {
    return transact(this.database, ['posts', 'previews', 'removed'], 'readwrite', async (transaction) => {
      const rows = [];
      for (const { post, preview } of removed) {
        transaction.objectStore('removed').delete(post.key);
        if (await answerOf(transaction.objectStore('posts').index('byKey').getKey(post.key))) continue;
        transaction.objectStore('posts').put(post);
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

  /** Deletes posts without remembering them: they made room for newer ones. @param {number[]} rows */
  drop(rows) {
    return transact(this.database, ['posts', 'previews'], 'readwrite', (transaction) => {
      for (const row of rows) deletePost(transaction, row);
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

/**
 * The stored post a sighting shows: the one with its key, or the same words of the same author under a weaker key.
 * @param {IDBTransaction} transaction
 * @param {{ key: string, contentKey: string }} sighting
 * @returns {Promise<Post|undefined>}
 */
async function findPost(transaction, { key, contentKey }) {
  const posts = transaction.objectStore('posts');
  const same = await answerOf(posts.index('byKey').get(key));
  if (same) return same;
  const alike = await answerOf(posts.index('byContent').getAll(contentKey));
  return alike.find((post) => isSamePost(post.key, key));
}

/** A stored post with what a new sighting adds. @param {Post} stored @param {NewPost} seen @returns {Post} */
function completed(stored, seen) {
  const better = isWeakKey(stored.key) && !isWeakKey(seen.key);
  return {
    ...stored,
    key: better ? seen.key : stored.key,
    url: (better && seen.url) || stored.url || seen.url,
    author: stored.author || seen.author,
    authorUrl: stored.authorUrl || seen.authorUrl,
    ad: stored.ad || seen.ad,
    collected: stored.collected || seen.collected,
    // Everything that was read from the old words goes with them.
    ...(hasGrown(stored, seen) ? { text: seen.text, contentKey: seen.contentKey, vector: seen.vector, familiar: seen.familiar, answers: {} } : {})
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
