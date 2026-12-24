/**
 * What somebody writes, in Chrome with the built extension: no page that shows a draft makes the reader take it. The
 * pages are in fixtures/pages/editors.js.
 */
import { expect, test } from '@playwright/test';
import { EVERY_PAGE } from '../../lib/sites.js';
import { EDITORS, OPEN_PAGES } from '../fixtures/pages/editors.js';
import { startExtension } from './helpers/extension.js';
import { recordMessages, startCollecting, storedPosts } from './helpers/pages.js';

const DRAFT = 'DRAFT of an answer that nobody else may see, longer than most of the posts here.';

/** @typedef {{ page: import('@playwright/test').Page, sent: () => Promise<any[]> }} Opened */

/**
 * Opens pages side by side in an extension that reads every site, and does something on each of them.
 * @template {{ address: string, html: string }} Fixture
 * @param {Fixture[]} fixtures
 * @param {(fixture: Fixture, opened: Opened) => Promise<void>} use
 */
async function onEachPage(fixtures, use) {
  const extension = await startExtension({ allow: [...EVERY_PAGE], viewport: { width: 1000, height: 800 } });
  try {
    const panel = await startCollecting(extension);
    await extension.change(panel, { type: 'set', name: 'everySite', value: true });
    const recorded = await recordMessages(extension.worker);
    await Promise.all(fixtures.map(async (fixture, i) => {
      // Each page has an address of its own, so that its messages can be told from those of the others.
      const address = fixture.address.replace('.example', `-${i}.example`).replace(/(?<=\/issues\/)\d+$/, `${i + 1}`);
      const { origin, pathname } = new URL(address);
      const start = pathname.startsWith('/moonpull/') ? address : origin;
      const page = await extension.context.newPage();
      await page.route(address, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture.html }));
      await page.goto(address);
      await page.waitForTimeout(500);
      await use(fixture, { page, sent: async () => (await recorded.messages()).filter((message) => message.page?.startsWith(start)) });
    }));
    expect(JSON.stringify(await storedPosts(panel))).not.toContain('DRAFT');
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** Scrolls to the end and back as a person does. @param {import('@playwright/test').Page} page */
async function lookAround(page) {
  await page.waitForTimeout(500);
  for (const place of [400, 800, 5000, 0]) {
    await page.evaluate((top) => scrollTo(0, top), place);
    await page.waitForTimeout(150);
  }
}

/** The authors of the posts that were sent. @param {any[]} messages */
const authorsIn = (messages) => new Set(messages.flatMap(({ posts = [] }) => posts.map((/** @type {any} */ post) => post.author)));

for (const part of [0, 1, 2]) {
  test(`a draft that a page shows five seconds after the last key is in no message (part ${part + 1})`, async () => {
    test.slow();
    await onEachPage(EDITORS.filter((_, i) => i % 3 === part), async ({ name, field, begin, show, authors }, { page, sent }) => {
      if (begin) await page.evaluate(begin);
      await page.locator(field).focus();
      await page.keyboard.type('DRAFT of an ');
      await page.keyboard.insertText('answer that nobody else may see, longer than most of the posts here.');
      await page.waitForTimeout(5000);
      await page.evaluate(show, DRAFT);
      await lookAround(page);
      expect(await page.locator('body').innerText(), name).toContain('DRAFT');
      const messages = await sent();
      expect.soft(JSON.stringify(messages), name).not.toContain('DRAFT');
      expect.soft(authorsIn(messages), name).toEqual(new Set(authors));
    });
  });
}

test('what others have written is read, although somebody could write there', async () => {
  await onEachPage(OPEN_PAGES, async ({ name, change, authors }, { page, sent }) => {
    await page.waitForTimeout(3000);
    await page.evaluate(change);
    await lookAround(page);
    expect.soft(authorsIn(await sent()), name).toEqual(new Set(authors));
  });
});
