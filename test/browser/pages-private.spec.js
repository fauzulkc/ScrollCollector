/**
 * Messages, mail and previews on sites that a person has added, in Chrome with the built extension: nothing of them is
 * sent. The pages are in fixtures/pages/private.js.
 */
import { expect, test } from '@playwright/test';
import { EVERY_PAGE } from '../../lib/sites.js';
import { PRIVATE_PAGES, PUBLIC_PAGES } from '../fixtures/pages/private.js';
import { startExtension } from './helpers/extension.js';
import { recordMessages, servePages, startCollecting, storedPosts } from './helpers/pages.js';

/** Runs something in an extension that reads every site. @param {Record<string, string>} pages @param {(opened: { extension: Awaited<ReturnType<typeof startExtension>>, panel: import('@playwright/test').Page, recorded: Awaited<ReturnType<typeof recordMessages>> }) => Promise<void>} use */
async function withPages(pages, use) {
  const extension = await startExtension({ allow: [...EVERY_PAGE], viewport: { width: 1000, height: 800 } });
  try {
    await servePages(extension.context, pages);
    const panel = await startCollecting(extension);
    await extension.change(panel, { type: 'set', name: 'everySite', value: true });
    await use({ extension, panel, recorded: await recordMessages(extension.worker) });
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** @param {any[]} messages @param {string} address @returns {string[]} the authors of the posts that a page has sent, from top to bottom */
const authorsFrom = (messages, address) => messages.filter(({ page }) => page === address).flatMap(({ posts = [] }) => posts.map((/** @type {any} */ post) => post.author));

for (const [name, fixtures] of [['what only a few people may read', PRIVATE_PAGES], ['what looks like it, but is for everybody', PUBLIC_PAGES]]) {
  test(`${name}: only the public posts of these pages are sent`, async () => {
    const pages = /** @type {typeof PRIVATE_PAGES} */ (fixtures);
    await withPages(Object.fromEntries(pages.map(({ address, html }) => [address, html])), async ({ extension, panel, recorded }) => {
      for (let from = 0; from < pages.length; from += 8) {
        await Promise.all(pages.slice(from, from + 8).map(async ({ address }) => {
          const page = await extension.context.newPage();
          await page.goto(address);
          for (const top of [0, 500, 5000]) {
            await page.waitForTimeout(500);
            await page.evaluate((place) => scrollTo(0, place), top);
          }
          await page.waitForTimeout(1000);
          await page.close();
        }));
      }
      const messages = await recorded.messages();
      expect(JSON.stringify([messages, await storedPosts(panel)])).not.toContain('PRIVATE');
      expect(Object.fromEntries(pages.map(({ name: page, address }) => [page, authorsFrom(messages, address)]))).toEqual(Object.fromEntries(pages.map(({ name: page, authors }) => [page, authors])));
    });
  });
}

test('a site that shows a letter and then a public page, without loading it: only the public page is sent', async () => {
  const reply = (/** @type {string} */ name, /** @type {string} */ text) => `<div class="reply"><a href="/u/${name}">${name}</a> <time>3 Nov</time><p>${text}</p></div>`;
  const address = 'https://talk.gates.example/';
  const html = `<!doctype html><html lang="en"><head><title>Gate Talk</title></head><body><main></main><script>
    function show(path, words) {
      history.pushState({}, '', path);
      document.querySelector('main').innerHTML = words;
    }
  </script></body></html>`;
  await withPages({ [address]: html }, async ({ extension, recorded }) => {
    const page = await extension.context.newPage();
    await page.goto(address);
    const show = (/** @type {string} */ path, /** @type {string} */ words) => page.evaluate(([to, content]) => /** @type {any} */ (globalThis).show(to, content), [path, words]);
    await show('/u/ada/messages/8', reply('cleo', 'PRIVATE Please do not tell anybody yet.') + reply('dana', 'PRIVATE I will not.'));
    await page.waitForTimeout(1500);
    await show('/t/which-gate-is-yours/7', reply('ada', 'Mine is behind the bakery.') + reply('ben', 'Green.'));
    await expect.poll(async () => (await recorded.posts()).map(({ author }) => author)).toEqual(['ada', 'ben']);
    await show('/u/ada/messages/9', reply('mira', 'PRIVATE The key is under the third stone.') + reply('ada', 'PRIVATE Thank you.'));
    await page.waitForTimeout(1500);
    expect(JSON.stringify(await recorded.messages())).not.toContain('PRIVATE');
  });
});
