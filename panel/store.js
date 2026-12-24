/**
 * The facts in the panel: posts, settings, state of the worker, and what the person is looking at.
 *
 * Everything is read from the database once. After that the worker names the posts that changed, and only those are
 * read again. The panel never writes: it asks the worker with command().
 */
import { NOTE, openDatabase, readAllPosts, readNote, readPosts, readPreview } from '../lib/collection/database.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { activePrompts, fingerprint } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';
import { defaultSettings, readSettings, SETTINGS_KEY } from '../lib/settings/settings.js';
import { isUpdateUnfinished } from './collecting.js';
import { arrange, NO_CHOICES, study } from './view.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/messages.js').Status} Status */
/** @typedef {import('./view.js').PanelPost} PanelPost */
/** @typedef {import('./view.js').Choices} Choices */
/** @typedef {import('../lib/settings/settings.js').Settings} Settings */
/** @typedef {Record<string, import('../lib/engine/engine.js').Reading>} Readings   what the model read from the prompts, by fingerprint */
/** @typedef {{ rows?: number[], removed?: number[], settings?: boolean, everything?: boolean }} Changed   what the worker says has changed (lib/messages.js) */
/** @typedef {{ id: number, text: string, action?: { label: string, run: () => void }, stays?: boolean }} Notice   a short message at the bottom of the panel */

/** So many messages are shown at a time, the newest. */
export const SHOWN_NOTICES = 2;

export class Store {
  /** @param {{ browser?: typeof chrome, openFile?: (path: string) => Promise<Response> }} [environment] */
  constructor({ browser = chrome, openFile = (path) => fetch(browser.runtime.getURL(path)) } = {}) {
    this.browser = browser;
    this.openFile = openFile;
    /** @type {'opening'|'open'|'failed'} */
    this.state = 'opening';
    /** @type {PanelPost[]} a post stays at its position until it, or the last one, is removed */
    this.posts = [];
    /** @type {Map<number, number>} row -> position */
    this.positions = new Map();
    /** @type {VectorTable} */
    this.table = /** @type {any} */ (undefined);
    this.settings = defaultSettings();
    /** settings.ignored, compiled. It remembers what it found out about a post, so it is only replaced by other lists. */
    this.rules = compileIgnoreRules(this.settings.ignored);
    /** @type {Readings} */
    this.readings = {};
    /** @type {Status|undefined} undefined until the worker has answered */
    this.status = undefined;
    /** @type {Choices} */
    this.choices = { ...NO_CHOICES };
    /** @type {Notice[]} the oldest first; the last SHOWN_NOTICES are shown, the others can still be answered */
    this.notices = [];
    /** The id of the newest message there has been: a later one always has a higher id. */
    this.lastNotice = 0;
    /** @type {Set<() => void>} */
    this.listeners = new Set();
    /** What was worked out last. The next time, only what has changed since then is worked out. @type {{ study: import('./view.js').Study, changed: Set<number> }|undefined} */
    this.before = undefined;
    /** What follows from posts and settings as they are now; undefined = not worked out yet. */
    this.studied = /** @type {import('./view.js').Study|undefined} */ (undefined);
    this.arranged = /** @type {import('./view.js').View|undefined} */ (undefined);
    /** @type {Changed[]} what the worker has said and follow() has not taken in yet */
    this.waiting = [];
    /** Resolves when everything that has arrived is taken in. */
    this.last = Promise.resolve();
  }

  /** Reads everything and follows the worker from then on. */
  async open() {
    /** What the worker said last about itself. @type {Status} */
    let latest;
    let isReadingAgain = false;
    /**
     * What is here may be from before the worker had brought over the settings and posts of an older version. So its
     * first word, and the end of that work, are only passed on when everything has been read after them.
     * @param {Status} status
     */
    const hear = (status) => {
      latest = status;
      if (isUpdateUnfinished(status) || (this.status && !isUpdateUnfinished(this.status))) {
        this.status = status;
        this.changed();
      } else if (!isReadingAgain) {
        isReadingAgain = true;
        this.last = this.last.then(async () => {
          // Settings are brought over before posts: whoever has both has everything.
          if (this.status || !this.settings.hasStarted || !this.posts.length) this.waiting.push({ everything: true });
          await this.follow();
        }).catch((error) => this.fail(error)).then(() => {
          isReadingAgain = false;
          this.status = latest;
          this.changed();
        });
      }
    };
    this.browser.runtime.onMessage.addListener((/** @type {any} */ message, /** @type {any} */ sender) => {
      if (sender.id !== this.browser.runtime.id || sender.tab) return;
      if (message.type === MESSAGE.STATUS) hear(message.status);
      else if (message.type === MESSAGE.CHANGED) {
        this.waiting.push(message);
        this.last = this.last.then(() => this.follow()).catch((error) => this.fail(error));
      }
    });
    // First, because it also starts the worker, which may have posts of an older version to bring over.
    const asked = this.ask(MESSAGE.GET_STATUS).then((answer) => { if (answer.ok) hear(answer.status); });
    this.last = this.last.then(async () => {
      this.database = await openDatabase();
      this.table = await VectorTable.create(this.openFile);
      this.useSettings(await this.readSettings());
      this.replaceEverything(await readAllPosts(this.database));
      this.state = 'open';
      this.changed();
    }).catch((error) => this.fail(error));
    await asked;
    await this.last;
  }

  /** @param {unknown} error */
  fail(error) {
    console.error('[ScrollCollector]', error);
    this.state = 'failed';
    this.changed();
  }

  /**
   * Takes in everything the worker has said, all of it together: posts often arrive in groups, one message each.
   * First everything is read, then everything is used at once, so that the screen is never drawn with half of it.
   */
  async follow() {
    const messages = this.waiting.splice(0);
    if (!messages.length || this.state === 'failed') return; // the person reads it until they open the panel again
    const everything = messages.some((message) => message.everything);
    // Who says last that a post was stored or removed is right.
    const named = new Map(messages.flatMap(({ rows = [], removed = [] }) => [...rows.map((row) => /** @type {const} */ ([row, true])), ...removed.map((row) => /** @type {const} */ ([row, false]))]));
    const stored = [...named.keys()].filter((row) => named.get(row));

    const chosen = everything || messages.some((message) => message.settings) ? await this.readSettings(everything ? {} : this.readings) : undefined;
    if (everything) {
      this.replaceEverything(await readAllPosts(this.requireDatabase()));
    } else if (named.size) {
      const posts = stored.length ? await readPosts(this.requireDatabase(), stored) : [];
      for (const post of posts) {
        this.put(post);
        named.delete(post.row);
      }
      for (const row of named.keys()) this.take(row);
    }
    if (chosen) this.useSettings(chosen);
    this.studied = undefined;
    this.changed();
  }

  requireDatabase() {
    if (!this.database) throw new Error('The collection is not open.');
    return this.database;
  }

  /** @param {Readings} [known]   what is there already of the prompts */
  async readSettings(known = this.readings) {
    const stored = await this.browser.storage.local.get(SETTINGS_KEY);
    const settings = readSettings(stored[SETTINGS_KEY]);
    // Only when a prompt is new here: while the worker tidies, the database answers after half a second.
    const isNew = settings.prompts.some(({ text }) => !known[fingerprint(text)]);
    return { settings, readings: isNew ? /** @type {Readings} */ ((await readNote(this.requireDatabase(), NOTE.PROMPTS)) ?? {}) : known };
  }

  /** Both at once: a prompt is never drawn with the readings from before it. @param {{ settings: Settings, readings: Readings }} chosen */
  useSettings({ settings, readings }) {
    this.rules = this.rulesOf(settings);
    this.settings = settings;
    this.readings = readings;
  }

  /** @param {Settings} settings */
  rulesOf({ ignored }) {
    const { ignored: known } = this.settings;
    return ignored === known || JSON.stringify(ignored) === JSON.stringify(known) ? this.rules : compileIgnoreRules(ignored);
  }

  /** @param {Post[]} posts   the whole collection */
  replaceEverything(posts) {
    this.before = undefined;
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
    this.before?.changed.add(position);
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
    this.before?.changed.add(position);
  }

  /** What follows from posts and settings (panel/view.js). */
  get study() {
    if (!this.studied) {
      this.studied = this.studyWith(this.settings, this.readings);
      this.before = { study: this.studied, changed: new Set() };
      this.arranged = undefined;
    }
    return this.studied;
  }

  /**
   * What would follow from the same posts with these settings. The panel goes on with its own.
   * @param {Settings} settings
   * @param {Readings} readings
   */
  studyWith(settings, readings) {
    const active = activePrompts(settings);
    const prompts = active.flatMap((prompt) => {
      const name = fingerprint(prompt.text);
      return readings[name] ? [{ ...prompt, fingerprint: name, ...readings[name] }] : [];
    });
    const knowsPrompts = active.filter((prompt) => prompt.collects).every((prompt) => prompts.some(({ id }) => id === prompt.id));
    return study({ posts: this.posts, table: this.table, prompts, knowsPrompts, settings, rules: this.rulesOf(settings) }, this.before);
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
      return (await this.browser.runtime.sendMessage({ type, ...fields })) ?? { ok: false, error: 'The extension did not answer. Please try again.', mayWorkNow: true };
    } catch {
      return { ok: false, error: 'The extension was updated or restarted. Close this panel and open it again.' };
    }
  }

  /**
   * Like ask(), and tells the person when it did not work.
   * @param {string} type @param {object} [fields]
   * @param {Notice['action']} [again]   what a person can press to try it again, where nothing else is left to press
   */
  async command(type, fields, again) {
    const answer = await this.ask(type, fields);
    if (!answer.ok) this.notify(answer.error, answer.mayWorkNow ? again : undefined);
    return answer;
  }

  /** Resolves when the panel shows the result, so that what is said about it next is true. @param {import('../lib/settings/changes.js').Change} change */
  async change(change) {
    const answer = await this.command(MESSAGE.CHANGE_SETTINGS, { change });
    await this.last;
    return answer;
  }

  /**
   * Shows a short message. One that offers something can be answered until its time is over, however many follow it.
   * @param {string} text
   * @param {Notice['action']} [action]
   * @param {number} [seconds]   Infinity: it stays until dismiss(), for a piece of work that takes long
   * @returns {number} its id
   */
  notify(text, action, seconds = 6) {
    const id = ++this.lastNotice;
    const notices = [...this.notices, { id, text, action, stays: seconds === Infinity }];
    this.notices = notices.filter((notice, i) => notice.action || notice.stays || i >= notices.length - SHOWN_NOTICES);
    if (seconds !== Infinity) setTimeout(() => this.dismiss(id), seconds * 1000);
    this.changed();
    return id;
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
