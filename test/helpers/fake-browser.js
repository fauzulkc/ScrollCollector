/** A browser for the worker's tests: storage, messages, tabs, permissions and content scripts, all in memory. */
import { readFile } from 'node:fs/promises';

const EXTENSION = 'chrome-extension://scrollcollector/';

/** Chrome serves the files of the extension at these addresses. */
const openWebsite = globalThis.fetch;
globalThis.fetch = async (address, options) => (String(address).startsWith(EXTENSION) ? new Response(await readFile(String(address).slice(EXTENSION.length))) : openWebsite(address, options));

export function createFakeBrowser({ stored = {}, allowed = [], tabs = [] } = {}) {
  const local = new Map(Object.entries(structuredClone(stored)));
  const session = new Map();
  /** @type {any[]} messages the worker sent to the panel */
  const told = [];
  /** @type {any[]} messages the worker sent to tabs */
  const toldTabs = [];
  /** @type {any[]} */
  const started = [];
  let scripts = [];
  const area = (map) => ({
    async get(keys) {
      const names = keys == null ? [...map.keys()] : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
      return Object.fromEntries(names.filter((name) => map.has(name)).map((name) => [name, structuredClone(map.get(name))]));
    },
    async set(items) { for (const [name, value] of Object.entries(items)) map.set(name, structuredClone(value)); },
    async remove(keys) { for (const name of [keys].flat()) map.delete(name); },
    async clear() { map.clear(); },
    async getBytesInUse(keys) { return Object.values(await this.get(keys)).reduce((bytes, value) => bytes + JSON.stringify(value).length, 0); },
    async setAccessLevel() {}
  });
  const browser = {
    runtime: {
      id: 'scrollcollector',
      getURL: (path) => EXTENSION + path,
      sendMessage: async (message) => { told.push(structuredClone(message)); },
      getPlatformInfo: async () => ({ os: 'linux' })
    },
    storage: { local: area(local), session: area(session) },
    /** Chrome's guess at a language: a text about soup is German here, everything else English. */
    i18n: { detectLanguage: async (text) => ({ isReliable: false, languages: [{ language: /suppe/i.test(text) ? 'de' : 'en', percentage: 100 }] }) },
    permissions: { contains: async ({ origins = [] }) => origins.every((origin) => allowed.includes(origin)) },
    scripting: {
      getRegisteredContentScripts: async () => structuredClone(scripts),
      registerContentScripts: async (added) => {
        const double = added.find(({ id }) => scripts.some((script) => script.id === id));
        if (double) throw new Error(`Duplicate script ID '${double.id}'`);
        scripts.push(...added);
      },
      updateContentScripts: async (changed) => { scripts = scripts.map((script) => changed.find((other) => other.id === script.id) ?? script); },
      unregisterContentScripts: async ({ ids }) => { scripts = scripts.filter((script) => !ids.includes(script.id)); },
      executeScript: async ({ target }) => { started.push(target.tabId); }
    },
    tabs: {
      query: async ({ url } = {}) => (url ? tabs.filter((tab) => url.some((pattern) => matches(pattern, tab.url))) : tabs),
      sendMessage: async (id, message) => { toldTabs.push({ id, message }); }
    }
  };
  return { browser: /** @type {any} */ (browser), local, session, told, toldTabs, started, allowed, scripts: () => scripts };
}

/** Chrome match patterns, as far as the tests need them. @param {string} pattern @param {string} url */
function matches(pattern, url) {
  const [, scheme, host] = /^(\w+):\/\/([^/]+)\//.exec(pattern) ?? [];
  const address = new URL(url);
  if (`${scheme}:` !== address.protocol) return false;
  return host.startsWith('*.') ? address.hostname === host.slice(2) || address.hostname.endsWith(host.slice(1)) : host === '*' || host === address.hostname;
}

export const PANEL = { id: 'scrollcollector', url: `${EXTENSION}panel.html` };
/** @param {string} url */
export const page = (url) => ({ id: 'scrollcollector', url, tab: { id: 7 } });

/** Sends a message the way Chrome does. @param {any} app @param {object} message @param {object} [sender] @returns {Promise<any>} */
export function send(app, message, sender = PANEL) {
  return new Promise((resolve, reject) => {
    if (!app.onMessage(message, sender, resolve)) reject(new Error(`nobody answered ${/** @type {any} */ (message).type}`));
  });
}
