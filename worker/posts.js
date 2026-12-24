/** What the person does to posts in the panel. */
import { NOTE } from '../lib/collection/database.js';
import { eraseOlderData } from '../lib/collection/older-data.js';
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
  /** What can be taken back for a moment, by undo number: each gives the rows it has changed. @type {Map<number, () => Promise<number[]>>} */
  const undoable = new Map();
  /** A panel may still offer what another worker has done, so the numbers do not begin again with every start. */
  let lastUndo = Date.now();
  /** Parts of files that have come. */
  let parts = 0;

  /** @param {() => Promise<number[]>} takeBack */
  function offerUndo(takeBack) {
    const undo = ++lastUndo;
    undoable.set(undo, takeBack);
    setTimeout(() => undoable.delete(undo), (UNDO_SECONDS + 1) * 1000);
    return undo;
  }

  /** @param {unknown} rows @param {(post: Post) => Partial<Post>} marksOf   the fields that change */
  async function mark(rows, marksOf) {
    /** @type {Map<number, Partial<Post>>} */
    const before = new Map();
    const changed = await app.collection.change(asRows(rows), (post) => {
      const marks = marksOf(post);
      before.set(post.row, Object.fromEntries(Object.entries(post).filter(([name]) => name in marks)));
      return marks;
    });
    app.tell({ type: MESSAGE.CHANGED, rows: changed });
    return { undo: offerUndo(() => app.collection.change(changed, ({ row }) => before.get(row) ?? {})) };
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
    [MESSAGE.SET_FAVOURITE]: ({ rows, favourite }) => mark(rows, (post) => ({ favourite: favourite === true, collected: post.collected || favourite === true })),
    [MESSAGE.SET_KEPT]: ({ rows, kept }) => mark(rows, (post) => ({ kept: kept === true, collected: post.collected || kept === true })),
    [MESSAGE.SET_TOPIC]: ({ rows, topic }) => {
      if (topic !== null && !knownTopic(topic)) throw new Refusal('This topic does not exist.');
      return mark(rows, (post) => ({ topic, collected: post.collected || topic !== null }));
    },

    async [MESSAGE.REMOVE_POSTS]({ rows }) {
      const removed = await app.collection.remove(asRows(rows));
      app.tell({ type: MESSAGE.CHANGED, removed: removed.map(({ post }) => post.row) });
      app.inBackground(app.tidy.afterRemoval());
      return { undo: offerUndo(() => app.collection.restore(removed)), removed: removed.length };
    },
    async [MESSAGE.UNDO]({ undo }) {
      const takeBack = undoable.get(undo);
      if (!takeBack) throw new Refusal('It is too late to undo this.');
      undoable.delete(undo); // at once, so that a second click does nothing
      try {
        app.tell({ type: MESSAGE.CHANGED, rows: await takeBack() });
      } catch (error) {
        undoable.set(undo, takeBack);
        throw error;
      }
    },
    async [MESSAGE.ERASE_EVERYTHING]() {
      undoable.clear();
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
      // Written first: what somebody has just brought back must not be gone at the next tidying.
      if (restored.some(({ collected }) => !collected)) await app.collection.setNote(NOTE.RESTORED, Date.now());
      const known = await app.collection.look(restored);
      const rows = await app.collection.save(restored, { evenRemoved: true });
      app.status.noteStoring(true);
      app.tell({ type: MESSAGE.CHANGED, rows });
      app.inBackground(readAfter(part));
      return { added: new Set(rows.filter((_, i) => !known[i].stored)).size };
    }
  };
}
