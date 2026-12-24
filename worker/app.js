/**
 * The parts of the worker and what they share. Settings and collection live on the disk; what is kept here can be
 * read again at any time, because Chrome may stop the worker between two events.
 */
import { loadEngine, READING } from '../lib/engine/engine.js';
import { Collection } from '../lib/collection/collection.js';
import { NOTE, openDatabase, readNote } from '../lib/collection/database.js';
import { importOlderData } from '../lib/collection/older-data.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { MESSAGE } from '../lib/messages.js';
import { defaultSettings, readSettings, SETTINGS_KEY } from '../lib/settings/settings.js';
import { createCollector } from './collect.js';
import { createModel } from './model.js';
import { createOpinions } from './opinions.js';
import { createPages } from './pages.js';
import { createPostCommands } from './posts.js';
import { createPreviews } from './previews.js';
import { createPrompts } from './prompts.js';
import { createRouter } from './router.js';
import { createSettingsCommands } from './settings.js';
import { createStatus } from './status.js';
import { createTidy } from './tidy.js';

/**
 * @typedef {object} Environment   what the worker takes from the browser; tests bring their own
 * @property {typeof chrome} browser
 * @property {(path: string) => Promise<Response>} openFile   reads a file of the extension
 * @property {typeof loadEngine} loadEngine
 * @property {typeof fetch} fetch
 * @property {any} LanguageModel    the browser's own model, undefined when it has none
 * @property {(milliseconds: number) => Promise<void>} pause
 */

/**
 * @typedef {object} App
 * @property {Environment} environment
 * @property {import('../lib/collection/database.js').Database} database   from `ready` on
 * @property {Collection} collection           from `ready` on
 * @property {import('../lib/settings/settings.js').Settings} settings   the current ones, replaced as a whole
 * @property {import('../lib/matching/ignore.js').IgnoreRules} rules     settings.ignored, compiled
 * @property {Promise<void>} isUpgradeKnown     the status says whether posts of an older version are being brought over
 * @property {Promise<void>} ready             settings and collection can be used; when they could not be opened, whoever asks a little later has it tried again
 * @property {ReturnType<typeof createStatus>} status
 * @property {ReturnType<typeof createModel>} model
 * @property {ReturnType<typeof createPrompts>} prompts
 * @property {ReturnType<typeof createCollector>} collector
 * @property {ReturnType<typeof createOpinions>} opinions
 * @property {ReturnType<typeof createPreviews>} previews
 * @property {ReturnType<typeof createPages>} pages
 * @property {ReturnType<typeof createTidy>} tidy
 * @property {(settings: import('../lib/settings/settings.js').Settings) => void} useSettings
 * @property {() => boolean} isReading         pages are read at the moment
 * @property {(message: object) => void} tell  sends a message to the panel; nobody listens when it is closed
 * @property {<T>(work: () => Promise<T>) => Promise<T>} keepAwake   for work that no event waits for
 * @property {(work: Promise<unknown>) => void} inBackground         reports a failure instead of losing it
 * @property {ReturnType<typeof createRouter>} onMessage
 * @property {() => Promise<void>} start
 */

/** Chrome stops a worker after 30 seconds without an event or an extension call, even while it computes. */
const STILL_AWAKE_EVERY = 20_000;
/** Milliseconds. Open pages keep the worker awake, so it cannot wait for Chrome to start a new one. */
const TRIED_AGAIN_AFTER = 5000;
/** Milliseconds. What woke the worker may be a page with new posts: they are decided before all stored ones are gone through. */
const AFTER_THE_FIRST_POSTS = 2000;

/** @param {Partial<Environment>} [environment] @returns {App} */
export function createApp(environment = {}) {
  const browser = environment.browser ?? chrome;
  const app = /** @type {App} */ ({
    environment: {
      browser,
      openFile: environment.openFile ?? ((path) => fetch(browser.runtime.getURL(path))),
      loadEngine: environment.loadEngine ?? loadEngine,
      fetch: environment.fetch ?? ((...request) => fetch(...request)),
      LanguageModel: 'LanguageModel' in environment ? environment.LanguageModel : /** @type {any} */ (globalThis).LanguageModel,
      pause: environment.pause ?? ((milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); }))
    }
  });

  app.useSettings = (settings) => {
    app.settings = settings;
    app.rules = compileIgnoreRules(settings.ignored);
  };
  app.useSettings(defaultSettings());
  app.isReading = () => app.settings.hasStarted && !app.settings.paused && app.status.current.upgrade.state !== 'running' && app.status.current.upgrade.state !== 'failed';
  app.tell = (message) => {
    browser.runtime.sendMessage(message).catch(() => {});
  };
  app.keepAwake = async (work) => {
    const timer = setInterval(() => browser.runtime.getPlatformInfo(), STILL_AWAKE_EVERY);
    try {
      return await work();
    } finally {
      clearInterval(timer);
    }
  };
  app.inBackground = (work) => {
    work.catch((error) => console.error('[ScrollCollector]', error));
  };

  app.status = createStatus(app);
  app.model = createModel(app);
  app.prompts = createPrompts(app);
  app.collector = createCollector(app);
  app.opinions = createOpinions(app);
  app.previews = createPreviews(app);
  app.pages = createPages(app);
  app.tidy = createTidy(app);
  app.onMessage = createRouter(app, { ...app.collector.handlers, ...app.pages.handlers, ...app.opinions.handlers, ...createPostCommands(app), ...createSettingsCommands(app), ...app.status.handlers });

  const { promise: isUpgradeKnown, resolve: noteUpgrade } = Promise.withResolvers();
  app.isUpgradeKnown = isUpgradeKnown;
  /** @type {PromiseWithResolvers<void>} */
  let opening = Promise.withResolvers();
  let failedAt = Infinity;
  Object.defineProperty(app, 'ready', {
    get() {
      if (Date.now() - failedAt >= TRIED_AGAIN_AFTER) {
        failedAt = Infinity;
        opening = Promise.withResolvers();
        app.inBackground(app.start());
      }
      return opening.promise;
    }
  });

  app.start = async () => {
    let hasUnread;
    try {
      hasUnread = await open(app, () => noteUpgrade(undefined));
      opening.resolve();
    } catch (error) {
      opening.promise.catch(() => {});
      opening.reject(error);
      failedAt = Date.now();
      app.status.set({ upgrade: { state: 'failed', error: 'Your collection could not be opened, perhaps because this computer has no free space left.' } });
      noteUpgrade(undefined);
      throw error;
    }
    if (app.status.current.upgrade.state === 'failed') return;
    app.inBackground(app.pages.reachOpenTabs());
    app.inBackground(app.status.refresh());
    app.inBackground(goOn(app, hasUnread));
  };
  return app;
}

/**
 * Opens settings and collection, once per start; brings the data of an older version over first.
 * @param {App} app
 * @param {() => void} noteUpgrade   called as soon as the status says whether there is such data
 * @returns {Promise<boolean>} whether posts may be waiting to be read by the model
 */
async function open(app, noteUpgrade) {
  const storage = app.environment.browser.storage.local;
  // Settings, collection and keys are for the extension's own pages, not for the scripts in web pages.
  await storage.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
  app.database = await openDatabase();
  app.collection = new Collection(app.database);
  await app.status.recall();
  const isUpgrade = !(await readNote(app.database, NOTE.IMPORTED));
  if (isUpgrade) app.status.set({ upgrade: { state: 'running', error: '' } });
  else if (app.status.current.upgrade.state === 'failed') app.status.set({ upgrade: { state: 'none', error: '' } }); // the last try could not open anything
  noteUpgrade();
  if (isUpgrade) {
    try {
      const { posts } = await importOlderData({ storage, database: app.database });
      app.status.set({ upgrade: { state: posts ? 'done' : 'none', error: '' } });
    } catch (error) {
      // The old data is untouched and the next start tries again. Until then nothing is collected.
      app.status.set({ upgrade: { state: 'failed', error: `Your posts from the last version could not be brought over: ${error instanceof Error ? error.message : error}` } });
      console.error('[ScrollCollector]', error);
      return false;
    }
  }
  app.useSettings(readSettings((await storage.get(SETTINGS_KEY))[SETTINGS_KEY]));
  const hasUnread = await app.collection.useModel(READING);
  // A panel that was opened in the meantime has read what was there before the import, or before this model.
  if (hasUnread) app.tell({ type: MESSAGE.CHANGED, everything: true });
  return hasUnread;
}

/** Takes up the work that the last worker did not finish. @param {App} app @param {boolean} hasUnread */
async function goOn(app, hasUnread) {
  await app.prompts.read(); // first, because reading thousands of posts takes minutes and the panel compares them meanwhile
  if (hasUnread) await app.collector.readUnread();
  await app.environment.pause(AFTER_THE_FIRST_POSTS);
  await app.tidy.whenDue();
  await app.opinions.resume();
}
