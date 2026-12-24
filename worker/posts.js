/** What the person does to posts in the panel. */
import { contentKeyOf } from '../lib/identity.js';
import { TOPICS } from '../lib/matching/topics.js';
import { MAXIMUM_RESTORED, MESSAGE, UNDO_SECONDS } from '../lib/messages.js';
import { eraseOlderData } from '../lib/collection/import-v3.js';
import { shorten } from '../lib/text.js';
import { Refusal } from './router.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */

/** @param {unknown} rows @returns {number[]} */
const asRows = (rows) => (Array.isArray(rows) ? rows.filter((row) => Number.isInteger(row) && row > 0) : []);

/** @param {import('./app.js').App} app @returns {Record<string, import('./router.js').Handler>} */
export function createPostCommands(app) {
  /** What was removed a moment ago, by undo number. @type {Map<number, import('../lib/collection/collection.js').RemovedPost[]>} */
  const removals = new Map();
  let lastUndo = 0;

  /** @param {unknown} rows @param {(post: Post) => Partial<Post>} change */
  async function change(rows, change) {
    const changed = await app.collection.change(asRows(rows), change);
    app.tell({ type: MESSAGE.CHANGED, rows: changed });
  }

  return {
    // What the person marks belongs to the collection from then on, whatever the prompts say later.
    [MESSAGE.SET_FAVOURITE]: ({ rows, favourite }) => change(rows, (post) => ({ favourite: favourite === true, collected: post.collected || favourite === true })),
    [MESSAGE.SET_KEPT]: ({ rows, kept }) => change(rows, (post) => ({ kept: kept === true, collected: post.collected || kept === true })),
    [MESSAGE.SET_TOPIC]: ({ rows, topic }) => {
      if (topic !== null && !TOPICS.some(({ id }) => id === topic)) throw new Refusal('This topic does not exist.');
      return change(rows, () => ({ topic }));
    },

    async [MESSAGE.REMOVE_POSTS]({ rows }) {
      const removed = await app.collection.remove(asRows(rows));
      app.tell({ type: MESSAGE.CHANGED, removed: removed.map(({ post }) => post.row) });
      const undo = ++lastUndo;
      removals.set(undo, removed);
      setTimeout(() => removals.delete(undo), (UNDO_SECONDS + 1) * 1000);
      return { undo };
    },
    async [MESSAGE.UNDO]({ undo }) {
      const removed = removals.get(undo);
      if (!removed) throw new Refusal('It is too late to undo this.');
      removals.delete(undo);
      app.tell({ type: MESSAGE.CHANGED, rows: await app.collection.restore(removed) });
    },
    async [MESSAGE.ERASE_EVERYTHING]() {
      removals.clear();
      await app.collection.erase();
      await eraseOlderData({ storage: app.environment.browser.storage.local });
      app.status.set({ unread: 0, waiting: 0 });
      app.tell({ type: MESSAGE.CHANGED, everything: true });
    },

    /** Posts from a file the person exported: one that is stored already only gets its marks back. */
    async [MESSAGE.RESTORE_POSTS]({ posts }) {
      const restored = (Array.isArray(posts) ? posts.slice(0, MAXIMUM_RESTORED) : []).map(asRestored).filter((post) => post !== null);
      const known = await app.collection.look(restored);
      const rows = await app.collection.save(restored);
      const marks = new Map(rows.map((row, i) => [row, restored[i]]));
      await app.collection.change(rows, (post) => {
        const { favourite, kept, topic } = /** @type {Post} */ (marks.get(post.row));
        return { favourite: post.favourite || favourite, kept: post.kept || kept, topic: post.topic ?? topic, collected: true };
      });
      app.tell({ type: MESSAGE.CHANGED, rows });
      app.inBackground(app.collector.readUnread());
      return { added: known.filter(({ stored }) => !stored).length };
    }
  };
}

/** @param {any} post @returns {import('../lib/collection/collection.js').NewPost|null} */
function asRestored(post) {
  const text = (/** @type {string} */ name, /** @type {number} */ limit) => (typeof post?.[name] === 'string' ? post[name].slice(0, limit) : '');
  const body = shorten(text('text', 100_000).trim());
  if (!body || !text('key', 300) || !text('site', 253)) return null;
  const author = text('author', 200);
  return {
    key: text('key', 300),
    contentKey: contentKeyOf(body, author),
    site: text('site', 253),
    url: text('url', 2000),
    author,
    authorUrl: text('authorUrl', 2000),
    text: body,
    at: Number.isFinite(post.at) ? post.at : Date.now(),
    ad: post.ad === true,
    collected: true,
    favourite: post.favourite === true,
    kept: post.kept === true,
    topic: TOPICS.some(({ id }) => id === post.topic) ? post.topic : null,
    vector: null,
    familiar: false,
    answers: {}
  };
}
