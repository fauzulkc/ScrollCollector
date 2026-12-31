/** An extension that reads every site, and pages for it: feeds as sites nobody has described build them. */
import { expect } from '@playwright/test';
import { EVERY_PAGE } from '../../../lib/sites.js';
import { startExtension } from './extension.js';
import { recordMessages, servePages, startCollecting } from './pages.js';

/** @typedef {{ extension: Awaited<ReturnType<typeof startExtension>>, panel: import('@playwright/test').Page, recorded: Awaited<ReturnType<typeof recordMessages>>, open: (address: string) => Promise<import('@playwright/test').Page> }} Started */

/**
 * Starts the extension, serves pages under real addresses, and closes everything.
 * @param {Record<string, string>} pages
 * @param {(started: Started) => Promise<void>} use
 * @param {{ everySite?: boolean, viewport?: { width: number, height: number }, keepsPages?: boolean }} [settings]   keepsPages: see startExtension()
 */
export async function withPages(pages, use, { everySite = true, viewport = { width: 1000, height: 800 }, keepsPages } = {}) {
  const extension = await startExtension({ allow: [...EVERY_PAGE], viewport, keepsPages });
  try {
    await servePages(extension.context, pages);
    const panel = await startCollecting(extension);
    await extension.change(panel, { type: 'set', name: 'everySite', value: everySite });
    const recorded = await recordMessages(extension.worker);
    await use({
      extension,
      panel,
      recorded,
      async open(address) {
        const page = await extension.context.newPage();
        await page.goto(address);
        return page;
      }
    });
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** One post of a feed. @param {string} name @param {string} text */
export const postOf = (name, text) => `<article class="post"><a class="author" href="/@ada">Ada Quill</a> <a href="/posts/${name}"><time>3 Nov</time></a><div class="text">${text}</div></article>`;

/** @param {string} posts @param {string} [script] */
export const feedOf = (posts, script = '') => `<!doctype html><html lang="en"><head><title>A feed</title>
<style>body { margin: 0 } .post { height: 160px; margin-bottom: 20px } .is-short .rest { display: none }</style></head>
<body><main><p id="clock"></p><div class="feed">${posts}</div></main><script>${script}</script></body></html>`;
