/**
 * Where the page reader (content.js) runs. The manifest puts it on the default sites. On a site the person added it
 * runs once they have allowed the extension to read that site; Chrome asks them, and they can take it back.
 */
import { MESSAGE } from '../lib/messages.js';
import { DEFAULT_SITES, EVERY_PAGE, isReadable, pagesOf } from '../lib/sites.js';

const ADDED_SITES = 'added-sites';
const READER = 'content.js';
const DEFAULT_PAGES = DEFAULT_SITES.flatMap((site) => site.pages);

/** @param {import('./app.js').App} app */
export function createPages(app) {
  const { permissions, scripting, tabs } = app.environment.browser;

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

  /** Makes Chrome start the reader on exactly the allowed pages. @returns {Promise<string[]>} pages that are new */
  async function register() {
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

  /** Starts the reader in tabs that were open before it could run there. It stops an older copy of itself. @param {string[]} pages */
  async function startIn(pages) {
    if (!pages.length) return;
    for (const tab of await tabs.query({ url: pages })) {
      if (tab.id !== undefined && !tab.discarded) scripting.executeScript({ target: { tabId: tab.id }, files: [READER] }).catch(() => {});
    }
  }

  return {
    register,
    /** After installing or updating: open pages have no reader, or one that has lost its extension. */
    async reachOpenTabs() {
      await app.ready;
      await register();
      await startIn([...DEFAULT_PAGES, ...(await allowedPages())]);
    },
    /** The person allowed a site or took it back. */
    async accessChanged() {
      await app.ready;
      await startIn(await register());
      app.tell({ type: MESSAGE.CHANGED, settings: true });
    },
    /** Tells every page whether it is read now, and whether posts it was refused are worth offering again. */
    async settingsChanged({ offerAgain = false } = {}) {
      await startIn(await register());
      for (const tab of await tabs.query({})) {
        if (tab.id === undefined || !tab.url) continue; // Chrome shows addresses of allowed sites only
        const enabled = app.isReading() && isReadable(new URL(tab.url).hostname, app.settings);
        tabs.sendMessage(tab.id, { type: MESSAGE.PAGE_STATE, enabled, offerAgain }).catch(() => {});
      }
    },
    handlers: {}
  };
}
