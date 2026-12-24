/**
 * From a post on a page to a post in the collection: check it, read it with the model, compare it with the prompts,
 * store it. Nothing here depends on how large the collection is.
 */
import { hasGrown } from '../lib/collection/collection.js';
import { cleanUrl, contentKeyOf, isWeakKey } from '../lib/identity.js';
import { BAND, bestBand, collectingPrompts } from '../lib/matching/matching.js';
import { MAXIMUM_POSTS, MESSAGE, POST_STATUS } from '../lib/messages.js';
import { isReadable, siteOf } from '../lib/sites.js';
import { shorten } from '../lib/text.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/collection/collection.js').NewPost} NewPost */
/** @typedef {{ post: NewPost, image: string }} Sighting */

const LONGEST_KEY = 300;
const LONGEST_NAME = 200;
/** Posts of an import or of an older model that are read before they are stored together. */
const READ_TOGETHER = 16;

/** @param {import('./app.js').App} app */
export function createCollector(app) {
  /** @param {string} host */
  const isWanted = (host) => app.isReading() && isReadable(host, app.settings);

  /**
   * @param {unknown[]} seen
   * @param {string} host   of the page, as the browser reports it
   * @returns {Promise<string[]>} a POST_STATUS for each
   */
  async function collect(seen, host) {
    const site = siteOf(host);
    const sightings = seen.map((post) => checked(post, site));
    const results = new Array(sightings.length).fill(POST_STATUS.IGNORED);
    const known = await app.collection.look(sightings.map((sighting) => sighting?.post ?? { key: '', contentKey: '' }));

    /** @type {{ at: number, sighting: Sighting }[]} */
    const wanted = [];
    for (const [at, sighting] of sightings.entries()) {
      if (!sighting || known[at].removed || isIgnored(sighting.post)) continue;
      const { stored } = known[at];
      if (stored && !addsSomething(stored, sighting.post)) {
        results[at] = stored.collected ? POST_STATUS.COLLECTED : POST_STATUS.POSSIBLE;
        continue;
      }
      wanted.push({ at, sighting });
    }
    if (!wanted.length) return results;

    const anyCollects = collectingPrompts(app.settings).length > 0;
    /** @type {typeof wanted} */
    const kept = [];
    for (const entry of wanted) {
      const { post } = entry.sighting;
      try {
        Object.assign(post, await app.model.readPost(post.text));
        const collecting = (await app.prompts.read()).filter((prompt) => prompt.collects);
        const band = bestBand(/** @type {Post} */ (post), collecting, app.settings.strictness);
        post.collected = collecting.length === 0 || band === BAND.MATCH;
        results[entry.at] = post.collected ? POST_STATUS.COLLECTED : band === BAND.POSSIBLE ? POST_STATUS.POSSIBLE : POST_STATUS.SKIPPED;
      } catch {
        // Without the model nobody can say whether it matches: the page offers it again. If everything is
        // collected anyway, it is stored now and read later.
        results[entry.at] = anyCollects ? POST_STATUS.RETRY : POST_STATUS.COLLECTED;
        post.collected = !anyCollects;
      }
      const isStored = Boolean(known[entry.at].stored);
      if (results[entry.at] !== POST_STATUS.RETRY && (results[entry.at] !== POST_STATUS.SKIPPED || isStored || app.settings.rememberSkipped)) kept.push(entry);
    }

    // The person may have paused, or ignored this author, while the model was reading.
    const now = isWanted(host) ? kept.filter((entry) => !isIgnored(entry.sighting.post)) : [];
    for (const entry of kept) if (!now.includes(entry)) results[entry.at] = POST_STATUS.IGNORED;
    if (!now.length) return results;
    try {
      const rows = await app.collection.save(now.map((entry) => entry.sighting.post));
      app.tell({ type: MESSAGE.CHANGED, rows });
      now.forEach((entry, i) => {
        if (entry.sighting.image && results[entry.at] !== POST_STATUS.SKIPPED) app.previews.add(rows[i], entry.sighting.image);
      });
      app.opinions.consider(rows);
      app.inBackground(app.tidy.whenFull());
    } catch (error) {
      console.error('[ScrollCollector] posts could not be stored', error);
      for (const entry of now) results[entry.at] = POST_STATUS.RETRY;
    }
    return results;
  }

  /** @param {NewPost} post */
  const isIgnored = (post) => (post.ad && !app.settings.collectAds) || app.rules.reasonOf(post) !== '';

  return {
    /** Reads the posts the model has not seen: after an import, or when a new version brings another model. */
    async readUnread() {
      const waiting = await app.collection.unread();
      app.status.set({ unread: waiting.length });
      if (!waiting.length) return;
      await app.keepAwake(async () => {
        for (let from = 0; from < waiting.length; from += READ_TOGETHER) {
          const readings = new Map();
          for (const { row, text } of waiting.slice(from, from + READ_TOGETHER)) readings.set(row, { text, reading: await app.model.readPost(text) });
          // A text that has grown since was read when it was stored.
          const rows = await app.collection.change([...readings.keys()], (post) => (post.text === readings.get(post.row).text ? readings.get(post.row).reading : {}));
          app.tell({ type: MESSAGE.CHANGED, rows });
          app.status.set({ unread: Math.max(0, waiting.length - from - READ_TOGETHER) });
        }
      });
      await app.collection.unread(); // notes that nothing is left
    },

    handlers: {
      /** @param {{ posts: unknown }} message @param {chrome.runtime.MessageSender} sender */
      async [MESSAGE.POSTS]({ posts }, sender) {
        const host = hostOf(sender);
        const seen = Array.isArray(posts) ? posts.slice(0, MAXIMUM_POSTS) : [];
        if (!isWanted(host)) return { results: seen.map(() => POST_STATUS.IGNORED) };
        const { troubledSites } = app.status.current;
        if (seen.length && troubledSites.includes(siteOf(host))) app.status.set({ troubledSites: troubledSites.filter((site) => site !== siteOf(host)) });
        return { results: await collect(seen, host) };
      },
      /** @param {object} _ @param {chrome.runtime.MessageSender} sender */
      [MESSAGE.PAGE_READY](_, sender) {
        return { enabled: isWanted(hostOf(sender)) };
      },
      /** @param {object} _ @param {chrome.runtime.MessageSender} sender */
      [MESSAGE.PAGE_TROUBLE](_, sender) {
        const site = siteOf(hostOf(sender));
        const { troubledSites } = app.status.current;
        if (site && isWanted(hostOf(sender)) && !troubledSites.includes(site)) app.status.set({ troubledSites: [...troubledSites, site] });
      }
    }
  };
}

/** @param {chrome.runtime.MessageSender} sender */
function hostOf(sender) {
  try {
    return new URL(sender.url ?? '').hostname;
  } catch {
    return '';
  }
}

/** @param {Post} stored @param {NewPost} seen */
function addsSomething(stored, seen) {
  return hasGrown(stored, seen) || (!stored.author && seen.author !== '') || (!stored.url && seen.url !== '') || (isWeakKey(stored.key) && !isWeakKey(seen.key));
}

/**
 * A post as it is stored, from what a page sent. Pages are not trusted: every field is checked and cut.
 * @param {any} seen
 * @param {string} site
 * @returns {Sighting|null}
 */
function checked(seen, site) {
  const text = shorten(typeof seen?.text === 'string' ? seen.text.trim() : '');
  const key = typeof seen?.key === 'string' ? seen.key : '';
  if (!text || !key || key.length > LONGEST_KEY) return null;
  const author = typeof seen.author === 'string' ? seen.author.replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME) : '';
  return {
    post: {
      key,
      contentKey: contentKeyOf(text, author),
      site,
      url: cleanUrl(String(seen.url ?? '')),
      author,
      authorUrl: cleanUrl(String(seen.authorUrl ?? '')),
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
    },
    image: typeof seen.image === 'string' && seen.image.startsWith('https://') ? seen.image : ''
  };
}
