/**
 * From a post on a page to a post in the collection: check it, read it with the model, compare it with the prompts,
 * store it. Nothing here depends on how large the collection is.
 */
import { hasBetterKey, hasNewWords, newPost } from '../lib/collection/collection.js';
import { BAND, bestBand, collectingPrompts } from '../lib/matching/matching.js';
import { MAXIMUM_POSTS, MESSAGE, POST_STATUS } from '../lib/messages.js';
import { isReadable, normalizeHost, siteOf } from '../lib/sites.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/collection/collection.js').NewPost} NewPost */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */

/** What a page hears about a post, by its best band. */
const STATUS_OF_BAND = { [BAND.MATCH]: POST_STATUS.COLLECTED, [BAND.POSSIBLE]: POST_STATUS.POSSIBLE, [BAND.NONE]: POST_STATUS.SKIPPED };
/** Posts of an import or of an older model that are read before they are stored together. */
const READ_TOGETHER = 16;

/** @param {import('./app.js').App} app */
export function createCollector(app) {
  /** The list of unread posts has changed since it was read. */
  let looksAgain = false;
  /** @type {Promise<void>|undefined} */
  let reading;
  /** How often everything was erased. */
  let erasures = 0;

  /** @param {string} host */
  const isWanted = (host) => app.isReading() && isReadable(host, app.settings);
  /** @param {NewPost} post */
  const isIgnored = (post) => (post.ad && !app.settings.collectAds) || app.rules.reasonOf(post) !== '';
  const collectsAll = () => collectingPrompts(app.settings).length === 0;

  /**
   * @param {any[]} seen
   * @param {string} host   of the page
   * @returns {Promise<string[]>} a POST_STATUS for each
   */
  async function collect(seen, host) {
    const erasedBefore = erasures;
    const posts = seen.map((post) => newPost(post, siteOf(host)));
    /** @type {string[]} */
    const results = seen.map(() => POST_STATUS.IGNORED);
    const known = await app.collection.look(posts.map((post) => post ?? { key: '', contentKey: '', site: '', text: '' }));

    /** @type {{ position: number, post: NewPost, isStored: boolean }[]} */
    const wanted = [];
    for (const [position, post] of posts.entries()) {
      const { stored, removed } = known[position];
      if (!post || removed || isIgnored(post)) continue;
      if (stored && !addsSomething(stored, post) && (stored.collected || !collectsAll())) {
        results[position] = stored.collected ? POST_STATUS.COLLECTED : POST_STATUS.POSSIBLE;
        continue;
      }
      // Words that were read before are not read again.
      if (stored && !hasNewWords(stored, post)) Object.assign(post, { text: stored.text, vector: stored.vector, familiar: stored.familiar, answers: stored.answers });
      wanted.push({ position, post, isStored: stored !== undefined });
    }
    if (!wanted.length) return results;

    for (const { post } of wanted) if (!post.vector) Object.assign(post, await app.model.readPost(post.text).catch(() => null));
    const prompts = await readPrompts();

    // The model took a while, and the person may have erased everything, paused, changed a prompt or ignored somebody
    // since. From here to save() nothing waits any more, so every post is decided by the settings of this moment.
    if (erasures !== erasedBefore) return results.map(() => POST_STATUS.IGNORED);
    /** @type {typeof wanted} */
    const kept = [];
    for (const entry of wanted) {
      const { position, post, isStored } = entry;
      if (!isWanted(host) || isIgnored(post)) continue;
      const band = bandNow(post, prompts);
      post.collected = band === BAND.MATCH;
      results[position] = band === undefined ? POST_STATUS.RETRY : STATUS_OF_BAND[band];
      if (band || (band === BAND.NONE && (isStored || app.settings.rememberSkipped))) kept.push(entry);
    }
    if (!kept.length) return results;

    try {
      const rows = await app.collection.save(kept.map(({ post }) => post));
      for (const [i, { position }] of kept.entries()) {
        const { image } = seen[position];
        const row = rows[i];
        if (row === null) results[position] = POST_STATUS.IGNORED; // removed a moment ago
        else if (results[position] !== POST_STATUS.SKIPPED && typeof image === 'string' && image.startsWith('https://')) app.previews.add(row, image);
      }
      const stored = rows.filter((row) => row !== null);
      app.tell({ type: MESSAGE.CHANGED, rows: stored });
      app.status.noteStoring(true);
      app.opinions.consider(stored, stored.filter((row) => !kept[rows.indexOf(row)].isStored));
      app.inBackground(app.tidy.whenFull(stored.length));
    } catch (error) {
      console.error('[ScrollCollector] posts could not be stored', error);
      app.status.noteStoring(false);
      for (const { position } of kept) results[position] = POST_STATUS.RETRY;
    }
    return results;
  }

  /** The prompts that collect now, also when the person changes one while the model reads it. @returns {Promise<ReadPrompt[]|null>} null without the model */
  async function readPrompts() {
    const { settings } = app;
    const prompts = await app.prompts.read(settings).catch(() => null);
    if (settings !== app.settings) return readPrompts();
    return prompts && prompts.filter((prompt) => prompt.collects);
  }

  /**
   * What a post is to the prompts that collect. Without the model nobody can say, unless everything is collected: then
   * it is stored now and read later.
   * @param {NewPost} post
   * @param {ReadPrompt[]|null} prompts
   */
  function bandNow(post, prompts) {
    if (collectsAll()) return BAND.MATCH;
    return prompts && post.vector ? bestBand(/** @type {Post} */ (post), prompts, app.settings.strictness) : undefined;
  }

  async function readAllUnread() {
    try {
      /** @type {Post[]} */
      let waiting;
      do {
        looksAgain = false;
        waiting = await app.collection.unread(); // notes when there are none
        app.status.set({ unread: waiting.length });
        for (let from = 0; from < waiting.length && !looksAgain; from += READ_TOGETHER) {
          app.status.set({ unread: waiting.length - from });
          const readings = new Map();
          for (const { row, text } of waiting.slice(from, from + READ_TOGETHER)) readings.set(row, { text, reading: await app.model.readPost(text) });
          // A text that is new since then was read when it was stored.
          const rows = await app.collection.change([...readings.keys()], (post) => (post.text === readings.get(post.row).text ? readings.get(post.row).reading : {}));
          app.tell({ type: MESSAGE.CHANGED, rows });
        }
      } while (waiting.length || looksAgain);
    } finally {
      reading = undefined;
    }
  }

  return {
    /** Reads the posts the model has not seen: after an import, from a file, or when a new version brings another model. */
    readUnread() {
      looksAgain = true;
      reading ??= app.keepAwake(readAllUnread);
      return reading;
    },
    /** Everything is being erased: the posts that are being read at this moment are part of it. */
    forget() {
      erasures++;
    },

    handlers: {
      /** @param {{ posts: unknown }} message @param {chrome.runtime.MessageSender} sender */
      async [MESSAGE.POSTS]({ posts }, sender) {
        const host = normalizeHost(sender.url);
        const seen = Array.isArray(posts) ? posts.slice(0, MAXIMUM_POSTS) : [];
        if (!isWanted(host)) return { results: seen.map(() => POST_STATUS.IGNORED) };
        if (seen.length) app.status.noteTrouble(siteOf(host), false);
        const { settings } = app;
        const results = await collect(seen, host);
        if (settings === app.settings) return { results };
        // The page has heard of the change already, before this answer. It would take a refusal for the last word.
        return { results: results.map((result) => (result === POST_STATUS.SKIPPED || result === POST_STATUS.IGNORED ? POST_STATUS.RETRY : result)) };
      },
      /** @param {object} _ @param {chrome.runtime.MessageSender} sender */
      [MESSAGE.PAGE_READY](_, sender) {
        return { enabled: isWanted(normalizeHost(sender.url)) };
      },
      /** @param {object} _ @param {chrome.runtime.MessageSender} sender */
      [MESSAGE.PAGE_TROUBLE](_, sender) {
        const host = normalizeHost(sender.url);
        if (isWanted(host)) app.status.noteTrouble(siteOf(host), true);
      }
    }
  };
}

/** @param {Post} stored @param {NewPost} seen */
function addsSomething(stored, seen) {
  return hasNewWords(stored, seen) || (!stored.author && seen.author !== '') || (!stored.url && seen.url !== '') || hasBetterKey(stored, seen);
}
