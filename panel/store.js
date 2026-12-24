/**
 * The facts in the panel: posts, settings, state of the worker, and what the person is looking at.
 *
 * Everything is read from the database once. After that the worker names the posts that changed, and only those are
 * read again. The panel never writes: it asks the worker with command().
 */
import { NOTE, openDatabase, readAllPosts, readNote, readPosts, readPreview } from '../lib/collection/database.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';
import { defaultSettings, readSettings, SETTINGS_KEY } from '../lib/settings/settings.js';
import { arrange, NO_CHOICES, study } from './view.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/messages.js').Status} Status */
/** @typedef {import('./view.js').PanelPost} PanelPost */
/** @typedef {import('./view.js').Choices} Choices */
/** @typedef {{ id: number, text: string, action?: { label: string, run: () => void } }} Notice   a short message at the bottom of the panel */

export class Store {
  /** @param {{ browser?: typeof chrome, openFile?: (path: string) => Promise<Response> }} [environment] */
  constructor({ browser = chrome, openFile = (path) => fetch(browser.runtime.getURL(path)) } = {}) {
    this.browser = browser;
    this.openFile = openFile;
    /** @type {'opening'|'open'|'failed'} */
    this.state = 'opening';
    this.error = '';
    /** @type {PanelPost[]} a post stays at its position until it, or the last one, is removed */
    this.posts = [];
    /** @type {Map<number, number>} row -> position */
    this.positions = new Map();
    /** @type {VectorTable} */
    this.table = /** @type {any} */ (undefined);
    this.settings = defaultSettings();
    /** settings.ignored, compiled. It remembers what it found out about a post, so it is only replaced by other lists. */
    this.rules = compileIgnoreRules(this.settings.ignored);
    /** @type {Record<string, { vector: Int8Array, familiar: boolean }>} what the model read from the prompts, by fingerprint */
    this.readings = {};
    /** @type {Status|undefined} undefined until the worker has answered */
    this.status = undefined;
    /** @type {Choices} */
    this.choices = { ...NO_CHOICES };
    /** @type {Notice[]} */
    this.notices = [];
    /** @type {Set<() => void>} */
    this.listeners = new Set();
    /** What was computed last; undefined = compute again. */
    this.studied = /** @type {import('./view.js').Study|undefined} */ (undefined);
    this.arranged = /** @type {import('./view.js').View|undefined} */ (undefined);
    /** Changes are applied one after the other, in the order they arrived. */
    this.last = Promise.resolve();
  }

  /** Reads everything and follows the worker from then on. */
  async open() {
    this.browser.runtime.onMessage.addListener((/** @type {any} */ message, /** @type {any} */ sender) => {
      if (sender.id !== this.browser.runtime.id || sender.tab) return;
      if (message.type === MESSAGE.STATUS) {
        this.status = message.status;
        this.changed();
      } else if (message.type === MESSAGE.CHANGED) {
        this.last = this.last.then(() => this.follow(message)).catch((error) => this.fail(error));
      }
    });
    this.last = this.last.then(async () => {
      this.database = await openDatabase();
      this.table = await VectorTable.create(this.openFile);
      await this.readSettings();
      await this.readEverything();
      this.state = 'open';
      this.changed();
    }).catch((error) => this.fail(error));
    await this.last;
    // This also starts the worker, which may have posts of an older version to bring over.
    const answer = await this.ask(MESSAGE.GET_STATUS);
    if (answer.ok) this.status = answer.status;
    this.changed();
  }

  /** @param {unknown} error */
  fail(error) {
    console.error('[ScrollCollector]', error);
    this.state = 'failed';
    this.error = error instanceof Error ? error.message : String(error);
    this.changed();
  }

  /** @param {{ rows?: number[], removed?: number[], settings?: boolean, everything?: boolean }} message */
  async follow({ rows = [], removed = [], settings, everything }) {
    if (this.state === 'failed') return; // the person reads why, until they open the panel again
    if (settings || everything) await this.readSettings();
    if (everything) await this.readEverything();
    if (rows.length) {
      const posts = await readPosts(this.requireDatabase(), rows);
      const found = new Set(posts.map((post) => post.row));
      for (const post of posts) this.put(post);
      for (const row of rows) if (!found.has(row)) this.take(row);
    }
    for (const row of removed) this.take(row);
    this.studied = undefined;
    this.changed();
  }

  requireDatabase() {
    if (!this.database) throw new Error('The collection is not open.');
    return this.database;
  }

  async readSettings() {
    const stored = await this.browser.storage.local.get(SETTINGS_KEY);
    const before = JSON.stringify(this.settings.ignored);
    this.settings = readSettings(stored[SETTINGS_KEY]);
    if (JSON.stringify(this.settings.ignored) !== before) this.rules = compileIgnoreRules(this.settings.ignored);
    this.readings = (await readNote(this.requireDatabase(), NOTE.PROMPTS)) ?? {};
  }

  async readEverything() {
    const posts = await readAllPosts(this.requireDatabase());
    this.posts = [];
    this.positions.clear();
    this.table.length = 0;
    this.table.reserve(posts.length);
    for (const post of posts) this.put(post);
  }

  /** Adds a post, or replaces the one with its row. @param {Post} post */
  put({ vector, ...post }) {
    const position = this.positions.get(post.row) ?? this.posts.length;
    this.positions.set(post.row, position);
    this.posts[position] = { ...post, isRead: vector !== null };
    if (vector) this.table.set(position, vector);
    else this.table.clear(position);
  }

  /** Takes a post out; the last one moves to its position. @param {number} row */
  take(row) {
    const position = this.positions.get(row);
    if (position === undefined) return;
    const last = /** @type {PanelPost} */ (this.posts.pop());
    this.positions.delete(row);
    this.table.remove(position);
    if (last.row === row) return;
    this.posts[position] = last;
    this.positions.set(last.row, position);
  }

  /** What follows from posts and settings (panel/view.js). */
  get study() {
    if (!this.studied) {
      const active = this.settings.prompts.filter((prompt) => prompt.enabled);
      const prompts = active.flatMap((prompt) => {
        const name = fingerprint(prompt.text);
        return this.readings[name] ? [{ ...prompt, fingerprint: name, ...this.readings[name] }] : [];
      });
      this.studied = study({
        posts: this.posts,
        table: this.table,
        prompts,
        knowsPrompts: active.filter((prompt) => prompt.collects).every((prompt) => prompts.some(({ id }) => id === prompt.id)),
        settings: this.settings,
        rules: this.rules
      });
      this.arranged = undefined;
    }
    return this.studied;
  }

  /** What is listed right now (panel/view.js). */
  get view() {
    const studied = this.study;
    // A prompt that was removed or switched off cannot be looked at any more.
    if (this.choices.prompt !== null && !studied.judged.has(this.choices.prompt)) this.choices = { ...this.choices, prompt: null };
    this.arranged ??= arrange(studied, this.choices);
    return this.arranged;
  }

  /** Changes what the person is looking at. @param {Partial<Choices>} choices */
  choose(choices) {
    this.choices = { ...this.choices, ...choices };
    this.arranged = undefined;
    this.changed();
  }

  /** @param {number} row @returns {Promise<Blob|undefined>} the small preview picture of a post */
  preview(row) {
    return readPreview(this.requireDatabase(), row);
  }

  /**
   * Asks the worker (lib/messages.js).
   * @param {string} type
   * @param {object} [fields]
   * @returns {Promise<any>} { ok: true, ... } or { ok: false, error }
   */
  async ask(type, fields = {}) {
    try {
      return (await this.browser.runtime.sendMessage({ type, ...fields })) ?? { ok: false, error: 'The extension did not answer. Please try again.' };
    } catch {
      return { ok: false, error: 'The extension was updated or restarted. Close this panel and open it again.' };
    }
  }

  /** Like ask(), and tells the person when it did not work. @param {string} type @param {object} [fields] */
  async command(type, fields) {
    const answer = await this.ask(type, fields);
    if (!answer.ok) this.notify(answer.error);
    return answer;
  }

  /** @param {import('../lib/settings/changes.js').Change} change */
  change(change) {
    return this.command(MESSAGE.CHANGE_SETTINGS, { change });
  }

  /** Shows a short message. @param {string} text @param {Notice['action']} [action] @param {number} [seconds] */
  notify(text, action, seconds = 6) {
    const notice = { id: Date.now() + Math.random(), text, action };
    this.notices = [...this.notices.slice(-2), notice];
    setTimeout(() => this.dismiss(notice.id), seconds * 1000);
    this.changed();
  }

  /** @param {number} id */
  dismiss(id) {
    this.notices = this.notices.filter((notice) => notice.id !== id);
    this.changed();
  }

  changed() {
    for (const listener of this.listeners) listener();
  }

  /** @param {() => void} listener @returns {() => void} stops listening */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
