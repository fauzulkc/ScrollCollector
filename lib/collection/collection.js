/**
 * Every write to the collection. Used by the service worker only.
 *
 * A write touches the posts it is about and nothing else, in one transaction: saving eight posts costs the same with
 * ten posts in the collection as with ten thousand, and a failure leaves everything as it was.
 */
import { answerOf, NOTE, postsAt, rangesOf, transact } from './database.js';
import { LONGEST_NAME } from './limits.js';
import { cleanUrl, contentKeyOf, identityOfUrl, isMostlySameText, isSamePost, isSameText, isWeakKey } from '../identity.js';
import { asText, shorten } from '../text.js';

/** @typedef {import('./database.js').Post} Post */
/** @typedef {Omit<Post, 'row'>} NewPost */
/** @typedef {{ post: Post, preview: Blob|undefined }} RemovedPost */
/** @typedef {NewPost & { row?: number }} WrittenPost   without a row until it is stored */
/** @typedef {Pick<Post, 'key'|'alias'|'contentKey'|'site'|'text'>} Sighting */
/** @typedef {{ key: string, contentKey: string }} Removal */

/** Names of removed posts that are remembered; the oldest are forgotten first. */
export const MAXIMUM_REMOVED = 5000;

/** Every letter of a Bengali or Chinese title takes nine characters in an address. */
const LONGEST_ADDRESS = 2000;
const LONGEST_KEY = LONGEST_ADDRESS + 'u:'.length;

/**
 * A page first shows the beginning of a long post. Its text replaces the stored one when it is this much longer;
 * a counter or a "see more" that slipped in does not make it a new text. Nor do the words around it on a page of
 * another site that shows the post.
 */
const LEAST_GROWTH = 20;
/** @param {{ text: string, site?: string }} stored @param {{ text: string, site?: string }} seen */
export const hasGrown = (stored, seen) => stored.site === seen.site && seen.text.length >= stored.text.length + LEAST_GROWTH;

/**
 * Whether the words of a sighting replace the stored ones: there are more of them, or their author has corrected them.
 * Far fewer do not: a list shows less of a post than its own page, and what an author takes back stays collected. An
 * open page is asked only whether a post has grown, or a countdown in it would be sent again and again.
 * @param {NewPost} stored
 * @param {NewPost} seen
 */
export function hasNewWords(stored, seen) {
  const isCorrected = () => stored.site === seen.site && seen.at >= stored.at && seen.text.length >= stored.text.length * 0.8 && !isSameText(stored.text, seen.text);
  return hasGrown(stored, seen) || isCorrected();
}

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
  const url = addressIn(seen.url);
  return {
    key: seen.key,
    alias: aliasIn(seen, url),
    contentKey: contentKeyOf(text, author),
    site,
    url,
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

/** @param {any} seen @param {string} url   its address @returns {string|undefined} */
function aliasIn({ key, alias }, url) {
  const other = key.startsWith('fb:') ? identityOfUrl(url)?.key : alias;
  return typeof other === 'string' && other !== key && other.length <= LONGEST_KEY ? other : undefined;
}

/** The part behind # may lead to one reply of a page. @param {unknown} value @returns {string} '' when it cannot be opened */
function addressIn(value) {
  const address = cleanUrl(String(value));
  const url = address && address + new URL(String(value)).hash;
  return url.length > LONGEST_ADDRESS ? '' : url;
}

export class Collection {
  /** @param {import('./database.js').Database} database */
  constructor(database) {
    this.database = database;
  }

  /**
   * What is known about posts that a page shows.
   * @param {Sighting[]} sightings
   * @returns {Promise<{ stored: Post|undefined, removed: boolean }[]>}
   */
  look(sightings) {
    return transact(this.database, ['posts', 'removed'], 'readonly', (transaction) => Promise.all(sightings.map(async (sighting) => {
      const { posts, removals } = await candidates(transaction, sighting);
      return { stored: storedAs(sighting, posts), removed: removals.some((removal) => isRemovalOf(removal, sighting)) };
    })));
  }

  /**
   * For many sightings at once.
   * @returns {Promise<(sighting: Sighting) => boolean>} whether the person has removed that post
   */
  async removalTest() {
    const removals = await transact(this.database, ['removed'], 'readonly', (transaction) => answerOf(transaction.objectStore('removed').getAll()));
    const [names, byContent] = [new Set(removals.map(({ key }) => key)), Map.groupBy(removals, ({ contentKey }) => contentKey)];
    return (sighting) => namesOf(sighting).some((name) => names.has(name)) || (byContent.get(sighting.contentKey) ?? []).some((removal) => isRemovalOf(removal, sighting));
  }

  /**
   * Stores posts. One that turns out to be stored already is completed instead, never doubled: new words replace the
   * old ones, a missing author or address is filled in, and a match makes an uncollected post a collected one.
   * One that was removed stays away, also when that happened a moment ago.
   * @param {NewPost[]} seen
   * @param {{ evenRemoved?: boolean }} [options]   the person brings them back from a file
   * @returns {Promise<(number|null)[]>} their rows, in the same order; null = it was removed
   */
  save(seen, { evenRemoved = false } = {}) {
    return transact(this.database, ['posts', 'removed', 'notes'], 'readwrite', async (transaction) => {
      const found = await Promise.all(seen.map((post) => candidates(transaction, post)));
      /** What will be written, each post once. @type {WrittenPost[]} */
      const written = [];
      const places = seen.map((post, i) => {
        const removals = found[i].removals.filter((removal) => isRemovalOf(removal, post));
        if (removals.length && !evenRemoved) return null;
        for (const { key } of removals) transaction.objectStore('removed').delete(key);
        // One before it in this batch may be the same post, or have completed a stored one. The oldest is looked at first,
        // as the database gives them.
        const known = [...found[i].posts.map((stored) => written.find(({ row }) => row === stored.row) ?? stored), ...written];
        const same = storedAs(post, known.sort((a, b) => (a.row ?? Number.MAX_SAFE_INTEGER) - (b.row ?? Number.MAX_SAFE_INTEGER)));
        if (!same) return written.push(post) - 1;
        const place = written.includes(same) ? written.indexOf(same) : written.push(same) - 1;
        written[place] = completed(same, post);
        return place;
      });
      // All of them are asked for before one is waited for: a post that cannot be stored leaves nobody waiting for the others.
      const requests = written.map((post) => transaction.objectStore('posts').put(post));
      const rows = await Promise.all(requests.map(answerOf));
      if (seen.some((post) => !post.vector)) transaction.objectStore('notes').put(true, NOTE.UNREAD);
      return places.map((place) => (place === null ? null : Number(rows[place])));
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
      const posts = await postsAt(transaction, rows);
      for (const post of posts) transaction.objectStore('posts').put({ ...post, ...change(post) });
      return posts.map(({ row }) => row);
    });
  }

  /**
   * Removes posts and remembers their names, so that a page that still shows them does not bring them back.
   * @param {number[]} rows
   * @returns {Promise<RemovedPost[]>} what restore() needs to take it back
   */
  remove(rows) {
    return transact(this.database, ['posts', 'previews', 'removed'], 'readwrite', async (transaction) => {
      const [posts, previews] = await Promise.all([postsAt(transaction, rows), previewsAt(transaction, rows)]);
      deletePosts(transaction, rows);
      await remember(transaction.objectStore('removed'), posts);
      return posts.map((post) => ({ post, preview: previews.get(post.row) }));
    });
  }

  /** Takes back a remove(). @param {RemovedPost[]} removed @returns {Promise<number[]>} */
  restore(removed) {
    return transact(this.database, ['posts', 'previews', 'removed', 'notes'], 'readwrite', async (transaction) => {
      const stored = await Promise.all(removed.map(({ post }) => answerOf(transaction.objectStore('posts').index('byKey').getKey(post.key))));
      const missing = removed.filter((_, i) => stored[i] === undefined);
      for (const { post, preview } of missing) {
        transaction.objectStore('posts').put(post);
        if (preview) transaction.objectStore('previews').put(preview, post.row);
      }
      // Of more posts than this only the newest were remembered.
      for (const { post } of removed.slice(-MAXIMUM_REMOVED)) for (const name of namesOf(post)) transaction.objectStore('removed').delete(name);
      if (missing.some(({ post }) => !post.vector)) transaction.objectStore('notes').put(true, NOTE.UNREAD);
      return missing.map(({ post }) => post.row);
    });
  }

  /** @returns {Promise<number>} how many posts are stored */
  count() {
    return transact(this.database, ['posts'], 'readonly', (transaction) => answerOf(transaction.objectStore('posts').count()));
  }

  /**
   * Deletes posts without remembering them: they make room for newer ones. One that the person has marked or a prompt
   * has collected since they were read stays.
   * @param {Pick<Post, 'row'|'collected'>[]} posts   as they were read
   * @returns {Promise<number[]>} the rows that are gone
   */
  drop(posts) {
    const wasCollected = new Map(posts.map(({ row, collected }) => [row, collected]));
    return transact(this.database, ['posts', 'previews'], 'readwrite', async (transaction) => {
      const now = await postsAt(transaction, [...wasCollected.keys()]);
      const dropped = now.filter((post) => !post.favourite && !post.kept && post.collected === wasCollected.get(post.row)).map(({ row }) => row);
      deletePosts(transaction, dropped);
      return dropped;
    });
  }

  /** Empties the collection: posts, pictures, second opinions and the names of removed posts. */
  erase() {
    return transact(this.database, ['posts', 'previews', 'removed'], 'readwrite', (transaction) => {
      for (const name of transaction.objectStoreNames) transaction.objectStore(name).clear();
    });
  }

  /**
   * Prepares the database for this model. Vectors of another one, or of another way to read, mean nothing to it: they
   * are taken out, and the posts are read again in the background.
   * @param {string} model   READING of lib/engine/engine.js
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
    return this.changeNote(name, () => value);
  }

  /** @param {string} name one of NOTE @param {(before: any) => unknown} change */
  changeNote(name, change) {
    return transact(this.database, ['notes'], 'readwrite', async (transaction) => {
      const notes = transaction.objectStore('notes');
      notes.put(change(await answerOf(notes.get(name))), name);
    });
  }
}

/** @param {{ key: string, alias?: string }} post */
const namesOf = ({ key, alias }) => (alias ? [key, alias] : [key]);

/**
 * The stored posts and the removals a sighting may belong to: those with one of its names, and those whose words begin alike.
 * @param {IDBTransaction} transaction
 * @param {Sighting} sighting
 * @returns {Promise<{ posts: Post[], removals: Removal[] }>}
 */
async function candidates(transaction, sighting) {
  const [posts, removed] = [transaction.objectStore('posts'), transaction.objectStore('removed')];
  const names = namesOf(sighting);
  /** @param {(name: string) => IDBRequest<any>} ask */
  const ofEach = (ask) => Promise.all(names.map((name) => answerOf(ask(name))));
  const [named, alsoNamed, alike, removals, alikeRemovals] = await Promise.all([
    ofEach((name) => posts.index('byKey').get(name)), ofEach((name) => posts.index('byAlias').getAll(name)), answerOf(posts.index('byContent').getAll(sighting.contentKey)),
    ofEach((name) => removed.get(name)), answerOf(removed.index('byContent').getAll(sighting.contentKey))
  ]);
  return { posts: [...named.filter(Boolean), ...alsoNamed.flat(), ...alike], removals: [...removals.filter(Boolean), ...alikeRemovals] };
}

/**
 * The stored post a sighting shows. Its key decides; then a second name; then the same words by the same author on the
 * same site, when one of the two has no good key.
 * @template {WrittenPost} T
 * @param {Sighting} sighting
 * @param {T[]} posts
 * @returns {T|undefined}
 */
function storedAs(sighting, posts) {
  const { key, contentKey, site, text } = sighting;
  const names = namesOf(sighting);
  // 0.11.0 named a post of another site by its words, and its address is the first link in it. That may lead elsewhere.
  const isNamedAlike = (/** @type {T} */ post) => namesOf(post).some((name) => names.includes(name)) && (!(isWeakKey(post.key) || isWeakKey(key)) || isMostlySameText(post.text, text));
  return posts.find((post) => post.key === key) ?? posts.find(isNamedAlike) ??
    posts.find((post) => post.contentKey === contentKey && post.site === site && isSamePost(post.key, key) && isSameText(post.text, text));
}

/**
 * Whether the person has removed the post of a sighting. Nothing is left of its words to compare, and it must not come
 * back: the same beginning by the same author is enough, on any site.
 * @param {Removal} removal
 * @param {Sighting} sighting
 */
function isRemovalOf(removal, sighting) {
  return namesOf(sighting).includes(removal.key) || (removal.contentKey === sighting.contentKey && isSamePost(removal.key, sighting.key));
}

/**
 * The names of a stored post after a sighting. One without a good key takes those of the sighting; what its address
 * said was a guess. A Facebook post whose photo is seen for the first time is named by it from then on.
 * @param {WrittenPost} stored
 * @param {NewPost} seen
 * @returns {{ key: string, alias?: string }}
 */
function namesAfter(stored, seen) {
  if (isWeakKey(stored.key) !== isWeakKey(seen.key)) return isWeakKey(stored.key) ? seen : stored;
  return seen.alias === stored.key ? seen : { key: stored.key, alias: stored.alias ?? seen.alias };
}

/** Whether a sighting gives a stored post a better key. @param {WrittenPost} stored @param {NewPost} seen */
export const hasBetterKey = (stored, seen) => namesAfter(stored, seen).key !== stored.key;

/** A stored post with what a new sighting, or a file of the person, adds. @param {WrittenPost} stored @param {NewPost} seen @returns {WrittenPost} */
function completed(stored, seen) {
  const { key, alias } = namesAfter(stored, seen);
  // Everything that was read from the old words goes with them.
  const { text, vector, familiar, answers } = hasNewWords(stored, seen) ? seen : stored;
  const author = stored.author || seen.author;
  return {
    ...stored,
    key,
    alias,
    contentKey: contentKeyOf(text, author),
    url: (key !== stored.key && seen.url) || stored.url || seen.url,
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

/** @param {IDBTransaction} transaction @param {number[]} rows @returns {Promise<Map<number, Blob>>} the pictures there are, by row */
async function previewsAt(transaction, rows) {
  const previews = transaction.objectStore('previews');
  const found = await Promise.all(rangesOf(rows).map(async (range) => {
    const [keys, pictures] = await Promise.all([answerOf(previews.getAllKeys(range)), answerOf(previews.getAll(range))]);
    return keys.map((key, i) => /** @type {[number, Blob]} */ ([key, pictures[i]]));
  }));
  return new Map(found.flat());
}

/** @param {IDBTransaction} transaction @param {number[]} rows */
function deletePosts(transaction, rows) {
  for (const range of rangesOf(rows)) {
    transaction.objectStore('posts').delete(range);
    transaction.objectStore('previews').delete(range);
  }
}

/** Remembers the names of posts that are removed now, up to MAXIMUM_REMOVED with those from before. @param {IDBObjectStore} store @param {Post[]} posts   oldest first */
async function remember(store, posts) {
  const at = Date.now();
  if (posts.length >= MAXIMUM_REMOVED) store.clear();
  for (const post of posts.slice(-MAXIMUM_REMOVED)) for (const key of namesOf(post)) store.put({ key, contentKey: post.contentKey, at });
  const excess = (await answerOf(store.count())) - MAXIMUM_REMOVED;
  if (excess <= 0) return;
  for (const key of await answerOf(store.index('byTime').getAllKeys(null, excess))) store.delete(key);
}
