/**
 * Every message between the parts of the extension. There are three senders:
 *
 *  - a page (content script): PAGE_READY, POSTS and PAGE_TROUBLE, nothing else is accepted from it;
 *  - the panel: everything under "panel to worker";
 *  - the worker: PAGE_STATE to a tab, CHANGED and STATUS to the panel.
 *
 * A message is { type, ...fields }. Every request is answered with { ok: true, ... } or { ok: false, error }, where
 * `error` is a sentence for a person, and `mayWorkNow: true` beside it means that the same request may succeed another
 * time. Messages carry row numbers, not stored posts: whoever needs a post reads it
 * from the database (lib/collection/database.js). The one exception is RESTORE_POSTS.
 */
export const MESSAGE = Object.freeze({
  // --- page to worker ---
  /** {} -> { enabled } whether posts of this page are read now */
  PAGE_READY: 'PAGE_READY',
  /** { posts: PagePost[] } (at most MAXIMUM_POSTS) -> { results: string[] } one POST_STATUS per post, in order */
  POSTS: 'POSTS',
  /** {} -> {} the page shows what should be posts, but none can be read: the site has probably changed its layout */
  PAGE_TROUBLE: 'PAGE_TROUBLE',

  // --- worker to page ---
  /**
   * { enabled, offerAgain } sent when settings that concern the page change. offerAgain: a prompt or an ignore list has
   * changed, so posts that were 'skipped' or 'ignored' and are still in the page may be wanted now.
   */
  PAGE_STATE: 'PAGE_STATE',

  // --- panel to worker: posts ---
  /** { rows, favourite } -> { undo } */
  SET_FAVOURITE: 'SET_FAVOURITE',
  /** { rows, kept } -> { undo } a kept post is never hidden by a prompt or an ignore list */
  SET_KEPT: 'SET_KEPT',
  /** { rows, topic } -> { undo } a topic id, or null for the computed one */
  SET_TOPIC: 'SET_TOPIC',
  /** { rows } -> { undo, removed } removes posts, and says how many were still there; pages that show them again do not bring them back */
  REMOVE_POSTS: 'REMOVE_POSTS',
  /** { undo } -> {} takes back exactly what one of the commands above has done, possible for UNDO_SECONDS */
  UNDO: 'UNDO',
  /** {} -> {} every post, picture, answer and removed key, favourites included, and what older versions left; settings and keys stay */
  ERASE_EVERYTHING: 'ERASE_EVERYTHING',
  /** { posts: RestoredPost[] } (at most MAXIMUM_RESTORED) -> { added } from a file the person exported earlier */
  RESTORE_POSTS: 'RESTORE_POSTS',

  // --- panel to worker: settings ---
  /** { change: Change } -> { settings } see lib/settings/changes.js */
  CHANGE_SETTINGS: 'CHANGE_SETTINGS',
  /** { text } -> { vector: number[], familiar, knowsLongWord } what a prompt text means, for the live count in the prompt editor */
  READ_PROMPT: 'READ_PROMPT',

  // --- panel to worker: second opinions ---
  /** { provider: 'openai'|'jev', value } -> { keys } '' removes the key */
  SET_KEY: 'SET_KEY',
  /** { provider: 'browser'|'openai'|'jev' } -> { milliseconds } asks one invented question */
  TEST_PROVIDER: 'TEST_PROVIDER',
  /** {} -> {} the panel started, finished or lost the download of the browser's own model (starting it needs a click there) */
  BROWSER_MODEL_CHANGED: 'BROWSER_MODEL_CHANGED',

  // --- panel to worker: state ---
  /** {} -> { status: Status } the only one that is answered while older posts are brought over, or when nothing can be opened */
  GET_STATUS: 'GET_STATUS',

  // --- worker to panel ---
  /** { rows?: number[], removed?: number[], settings?: true, everything?: true } what to read again from the database */
  CHANGED: 'CHANGED',
  /** { status: Status } */
  STATUS: 'STATUS'
});

/** The only messages a content script may send. @type {readonly string[]} */
export const PAGE_MESSAGES = Object.freeze([MESSAGE.PAGE_READY, MESSAGE.POSTS, MESSAGE.PAGE_TROUBLE]);

/** What became of a post a page sent. The page offers a 'retry' post again later; for the others see PAGE_STATE. */
export const POST_STATUS = Object.freeze({
  COLLECTED: 'collected',
  POSSIBLE: 'possible',
  SKIPPED: 'skipped',
  IGNORED: 'ignored',
  RETRY: 'retry'
});

/** Most posts in one POSTS message. */
export const MAXIMUM_POSTS = 8;
/** Most posts in one RESTORE_POSTS message. */
export const MAXIMUM_RESTORED = 200;
/** How long a removal or a mark can be undone. */
export const UNDO_SECONDS = 10;

/**
 * A post as the page reader sends it. The worker takes the site from the sender, not from here.
 * @typedef {object} PagePost
 * @property {string} key         lib/identity.js
 * @property {string} url         its address, '' when unknown
 * @property {string} author      '' when unknown
 * @property {string} authorUrl   '' when unknown
 * @property {string} text
 * @property {boolean} ad         the site marks it as promoted
 * @property {string} image       address of its preview picture, '' when it has none
 */

/** A post of a file the person exported; the worker checks every field again. @typedef {import('./collection/collection.js').NewPost} RestoredPost */

/**
 * @typedef {object} Status
 * @property {{ state: 'resting'|'loading'|'ready'|'failed', error: string }} model   the bundled model; it is loaded when a text needs it
 * @property {number} unread              stored posts it still has to read (after an import or a new model)
 * @property {string} storeError          why the last posts of a page could not be stored, '' when they were
 * @property {{ state: 'none'|'running'|'done'|'failed', error: string }} upgrade   bringing over the data of 0.11.0 or earlier
 * @property {{ state: 'unsupported'|'off'|'downloadable'|'downloading'|'ready'|'failed', error: string }} browser   the browser's own model
 * @property {{ state: 'off'|'no-key'|'no-access'|'ready'|'paused'|'failed', provider: 'none'|'openai'|'jev', error: string, usedToday: number }} cloud
 *   'no-access': Chrome has not been allowed to contact the service; 'paused': the limit of the day is used up
 * @property {number} waiting             possible matches that still wait for a second opinion
 * @property {string[]} troubledSites     sites whose posts could not be read since the browser was started
 * @property {import('./settings/secrets.js').Keys} keys
 */
