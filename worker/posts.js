/** What the person does to posts in the panel. */
import { eraseOlderData } from '../lib/collection/import-v3.js';
import { asRestored } from '../lib/export/restore.js';
import { MAXIMUM_RESTORED, MESSAGE, UNDO_SECONDS } from '../lib/messages.js';
import { knownTopic } from '../lib/settings/settings.js';
import { Refusal } from './router.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */

/** Milliseconds in which the next part of a file would have come. */
const AFTER_A_PART = 500;

/** @param {unknown} rows @returns {number[]} */
const asRows = (rows) => (Array.isArray(rows) ? rows.filter((row) => Number.isInteger(row) && row > 0) : []);

/** @param {import('./app.js').App} app @returns {Record<string, import('./router.js').Handler>} */
export function createPostCommands(app) {
  /** What was removed a moment ago, by undo number. @type {Map<number, import('../lib/collection/collection.js').RemovedPost[]>} */
  const removals = new Map();
  let lastUndo = 0;
  /** Parts of files that have come. */
  let parts = 0;

  /** @param {unknown} rows @param {(post: Post) => Partial<Post>} change */
  async function change(rows, change) {
    const changed = await app.collection.change(asRows(rows), change);
    app.tell({ type: MESSAGE.CHANGED, rows: changed });
  }

  /** A large file comes in many parts. The model starts after the last one, so that it does not hold them up. @param {number} part */
  async function readAfter(part) {
    await app.environment.pause(AFTER_A_PART);
    if (part !== parts) return;
    await app.collector.readUnread();
    await app.opinions.resume();
  }

  return {
    // What the person marks belongs to the collection from then on, whatever the prompts say later.
    [MESSAGE.SET_FAVOURITE]: ({ rows, favourite }) => change(rows, (post) => ({ favourite: favourite === true, collected: post.collected || favourite === true })),
    [MESSAGE.SET_KEPT]: ({ rows, kept }) => change(rows, (post) => ({ kept: kept === true, collected: post.collected || kept === true })),
    [MESSAGE.SET_TOPIC]: ({ rows, topic }) => {
      if (topic !== null && !knownTopic(topic)) throw new Refusal('This topic does not exist.');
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
      await eraseOlderData({ storage: app.environment.browser.storage.local });
      app.collector.forget();
      await app.collection.erase();
      app.status.set({ waiting: 0 });
      app.tell({ type: MESSAGE.CHANGED, everything: true });
      app.inBackground(app.collector.readUnread()); // stops when nothing is left to read
    },

    /** Posts from a file the person exported. One that is stored gets its marks back, one that was removed comes back. */
    async [MESSAGE.RESTORE_POSTS]({ posts }) {
      const part = ++parts;
      const restored = (Array.isArray(posts) ? posts.slice(0, MAXIMUM_RESTORED) : []).map(asRestored).filter((post) => post !== null);
      const known = await app.collection.look(restored);
      const rows = await app.collection.save(restored, { evenRemoved: true });
      app.tell({ type: MESSAGE.CHANGED, rows });
      app.inBackground(readAfter(part));
      return { added: new Set(rows.filter((_, i) => !known[i].stored)).size };
    }
  };
}
