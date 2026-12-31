/**
 * Where the page reader (content.js) runs. The manifest puts it on the default sites. On a site the person added it
 * runs once they have allowed the extension to read that site; Chrome asks them, and they can take it back.
 */
import { answerFor, sharedName } from '../content/linkedin-bridge.js';
import { MESSAGE } from '../lib/messages.js';
import { DEFAULT_SITES, EVERY_PAGE, isReadable, pagesOf, siteOf } from '../lib/sites.js';

const ADDED_SITES = 'added-sites';
const READER = 'content.js';
const DEFAULT_PAGES = DEFAULT_SITES.flatMap((site) => site.pages);
/** In chrome.storage.session, which Chrome empties when the extension is updated or switched off. */
const REACHED_KEY = 'hasReachedTabs';

/** @param {import('./app.js').App} app */
export function createPages(app) {
  const { permissions, scripting, storage: { session }, tabs } = app.environment.browser;

  /** @returns {Promise<string[]>} the pages of added sites that may be read */
  async function allowedPages() {
    const isAllowed = (/** @type {readonly string[]} */ origins) => permissions.contains({ origins: [...origins] });
    if (app.settings.everySite && (await isAllowed(EVERY_PAGE))) return [...EVERY_PAGE];
    const pages = [];
    for (const { host, enabled } of app.settings.sites) {
      if (!enabled || DEFAULT_SITES.some((site) => site.host === host)) continue;
      if (await isAllowed(pagesOf(host))) pages.push(...pagesOf(host));
    }
    return pages;
  }

  let last = Promise.resolve();
  /** @type {Promise<void>|undefined} */
  let reaching;

  /**
   * Makes Chrome start the reader on exactly the allowed pages, and starts it in the tabs that show new ones. One call
   * after the other: Chrome refuses a script that is registered already.
   */
  function register() {
    const work = last.then(async () => startIn(await registerPages()));
    last = work.catch(() => {});
    return work;
  }

  /** @returns {Promise<string[]>} pages that are new */
  async function registerPages() {
    const matches = await allowedPages();
    const [registered] = await scripting.getRegisteredContentScripts({ ids: [ADDED_SITES] });
    const before = registered?.matches ?? [];
    if (matches.length === before.length && matches.every((page) => before.includes(page))) return [];
    const script = { id: ADDED_SITES, js: [READER], matches, excludeMatches: DEFAULT_PAGES, runAt: /** @type {const} */ ('document_idle'), persistAcrossSessions: true };
    if (!matches.length) await scripting.unregisterContentScripts({ ids: [ADDED_SITES] });
    else if (registered) await scripting.updateContentScripts([script]);
    else await scripting.registerContentScripts([script]);
    return matches.filter((page) => !before.includes(page));
  }

  /** Starts the reader in tabs that were open before it could run there. @param {string[]} pages */
  async function startIn(pages) {
    if (!pages.length) return;
    for (const { id, url = '', discarded } of await tabs.query({ url: pages })) {
      if (id !== undefined && !discarded) startReader(id, siteOf(url)).catch(() => {});
    }
  }

  /** The reader stops an older copy of itself. @param {number} tabId @param {string} site */
  async function startReader(tabId, site) {
    const target = { tabId };
    if (site === 'linkedin.com') await startHelper(target);
    await scripting.executeScript({ target, files: [READER] });
  }

  /** On LinkedIn a helper in the page tells the reader which post a card shows. @param {{ tabId: number }} target */
  async function startHelper(target) {
    const proposed = crypto.randomUUID();
    const [name] = await scripting.executeScript({ target, func: sharedName, args: [proposed] });
    // A page that was loaded while the extension ran has its helper, and that one was there before any script of the page.
    if (name.result === proposed) await scripting.executeScript({ target, func: answerFor, args: [proposed], world: 'MAIN' });
  }

  /** Tells every page whether it is read now, and whether posts it was refused are worth offering again. */
  async function settingsChanged({ offerAgain = false } = {}) {
    await register();
    // Chrome shows the addresses of pages that the person allows, and no others.
    for (const { id, url = '' } of await tabs.query({})) {
      const enabled = app.isReading() && isReadable(url, app.settings);
      if (id !== undefined) tabs.sendMessage(id, { type: MESSAGE.PAGE_STATE, enabled, offerAgain }).catch(() => {});
    }
  }

  async function reach() {
    await app.ready;
    await register();
    if ((await session.get(REACHED_KEY))[REACHED_KEY]) return;
    await session.set({ [REACHED_KEY]: true });
    await startIn([...DEFAULT_PAGES, ...(await allowedPages())]);
  }

  return {
    settingsChanged,
    /** Once the extension was installed, updated or switched on, open pages have no reader, or one that has lost its extension. */
    reachOpenTabs() {
      reaching ??= reach();
      return reaching;
    },
    /** The person allowed a site or took it back, here or in Chrome's own settings. @param {string[]} [origins]   which ones */
    async accessChanged(origins = []) {
      await app.ready;
      await settingsChanged();
      // On a default site, Chrome starts the reader itself, but only when a page is loaded. '' = every website.
      const hosts = origins.map(siteOf);
      await startIn(DEFAULT_SITES.filter(({ host }) => hosts.includes(host) || hosts.includes('')).flatMap(({ pages }) => pages));
      app.tell({ type: MESSAGE.CHANGED, settings: true });
    },
    handlers: {}
  };
}
