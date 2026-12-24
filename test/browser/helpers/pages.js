/** Pages for browser tests: fixtures under real addresses, and what the page reader says about them. */
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES = path.resolve(import.meta.dirname, '../../fixtures');

/**
 * Serves pages. Every other address is answered with an empty 404, so a test never reaches the network.
 * @param {import('@playwright/test').BrowserContext} context
 * @param {Record<string, string>} pages   by address: a file below test/fixtures, or HTML
 */
export async function servePages(context, pages) {
  await context.route(/^https?:/, (route) => {
    const page = pages[route.request().url()];
    if (page === undefined) return route.fulfill({ status: 404, body: '' });
    const body = page.trimStart().startsWith('<') ? page : fs.readFileSync(path.join(FIXTURES, page), 'utf8');
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
  });
}

/**
 * The extension as it is after the first start, with these sites switched on.
 * @param {Awaited<ReturnType<typeof import('./extension.js').startExtension>>} extension
 * @param {string[]} [hosts]   added sites; startExtension() must allow their pages
 * @returns {Promise<import('@playwright/test').Page>} the panel, for changes of settings
 */
export async function startCollecting(extension, hosts = []) {
  const panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...hosts.map((host) => ({ type: 'set-site', host, enabled: true })));
  return panel;
}

/**
 * Writes down what pages send from now on.
 * @param {import('@playwright/test').Worker} worker
 */
export async function recordMessages(worker) {
  await worker.evaluate(() => {
    /** @type {any} */ (globalThis).recorded = [];
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (!sender.url?.startsWith('chrome-extension:')) /** @type {any} */ (globalThis).recorded.push({ ...message, page: sender.url });
    });
  });
  /** @returns {Promise<any[]>} */
  const messages = () => worker.evaluate(() => /** @type {any} */ (globalThis).recorded);
  return {
    /** @returns {Promise<any[]>} every message with the address of its `page`, oldest first */
    messages,
    /** @param {string} [host]   only from pages of this one @returns {Promise<import('../../../lib/messages.js').PagePost[]>} every post in them, oldest first */
    posts: async (host) => (await messages()).filter(({ page }) => !host || new URL(page).host === host).flatMap(({ posts }) => posts ?? [])
  };
}

/** @param {import('@playwright/test').Page} panel @returns {Promise<any[]>} the collection, oldest first */
export async function storedPosts(panel) {
  return panel.evaluate(async () => {
    const answerOf = (/** @type {IDBRequest} */ request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const database = /** @type {IDBDatabase} */ (await answerOf(indexedDB.open('scrollcollector')));
    const posts = await answerOf(database.transaction('posts').objectStore('posts').getAll());
    database.close();
    return posts.map((/** @type {any} */ post) => ({ ...post, vector: undefined }));
  });
}
