import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';

const COOKING = 'recipes people cook at home';
/** Quotes, commas, line breaks, an emoji, Arabic, a formula and three attempts to run something. */
const DIFFICULT = '=HYPERLINK("https://evil.example","open"), she said "soup, again"\n\nمرحبا بالعالم، هذا نص قصير\n\u{1f600}</p></script><script>window.hacked = 1</script><img src="https://evil.example/x.png" onerror="window.hacked = 2">';

/** @type {Awaited<ReturnType<typeof startExtension>>} */
let extension;
/** @type {import('@playwright/test').Page} */
let panel;
test.beforeEach(async () => {
  extension = await startExtension();
  panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true });
});
test.afterEach(() => extension.stop());

/** Presses a button of the Export page and gives the file that is saved. @param {string|RegExp} button */
async function save(button) {
  await panel.getByRole('tab', { name: 'Export' }).click();
  const [download] = await Promise.all([panel.waitForEvent('download'), panel.getByRole('button', { name: button }).click()]);
  const name = download.suggestedFilename();
  const path = test.info().outputPath(name);
  await download.saveAs(path);
  return { name, path, text: await readFile(path, 'utf8') };
}

/** What a person has of every post, by key. */
const facts = () => panel.evaluate(async () => {
  const database = await new Promise((resolve) => { indexedDB.open('scrollcollector').onsuccess = (event) => resolve(/** @type {any} */ (event.target).result); });
  const posts = await new Promise((resolve) => { database.transaction('posts').objectStore('posts').index('byKey').getAll().onsuccess = (/** @type {any} */ event) => resolve(event.target.result); });
  database.close();
  return posts.map(({ key, site, url, author, authorUrl, text, at, ad, favourite, kept, topic }) => ({ key, site, url, author, authorUrl, text, at, ad, favourite, kept, topic }));
});

test('difficult posts survive as a table, as a page, and as a backup that brings everything back', async () => {
  await extension.change(panel, { type: 'add-prompt', prompt: { id: 'cooking', name: 'Cooking', text: COOKING } });
  await seed(panel, [
    { key: 'x:1', site: 'linkedin.com', text: 'Trains are late', topic: 't4', at: new Date(2026, 9, 1, 9, 5).getTime() },
    { key: 'x:2', text: DIFFICULT, author: 'Sam <b>Hill</b>', kept: true, like: { prompt: COOKING, cosine: 0.6 } },
    { key: 'x:3', text: 'Soup for six\n\nCut the onions first.', favourite: true, like: { prompt: COOKING, cosine: 0.72 } }
  ]);

  const table = await save('Save 3 posts as CSV');
  expect(table.name).toMatch(/^scrollcollector-\d{4}-\d\d-\d\d-\d{4}-3-posts\.csv$/);
  expect(table.text).toContain(`"'${DIFFICULT.replaceAll('"', '""')}"`);
  const backup = await save('Save 3 posts as JSON');
  expect(JSON.parse(backup.text).posts.map(({ text }) => text)).toContain(DIFFICULT);

  const saved = await save('Save 3 posts as HTML');
  const page = await extension.context.newPage();
  /** @type {string[]} */
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(pathToFileURL(saved.path).href);
  const posts = page.getByRole('article');
  await expect(posts).toHaveCount(3);
  await expect(page.getByRole('heading', { level: 2 }).last()).toHaveText(/^Thursday,? 1 October 2026$/);
  expect(await posts.nth(1).locator('.text').evaluate((element) => element.textContent)).toBe(DIFFICULT);
  expect(await page.evaluate(() => [/** @type {any} */ (window).hacked, document.images.length, document.documentElement.scrollWidth])).toEqual([undefined, 0, 360]);

  // An Arabic line begins on the right, the English one above it on the left.
  const edges = await posts.nth(1).locator('.text').evaluate((element) => {
    const text = /** @type {Text} */ (element.firstChild);
    const range = document.createRange();
    const edgeOf = (/** @type {string} */ word) => {
      const at = text.data.indexOf(word);
      range.setStart(text, at);
      range.setEnd(text, at + word.length);
      const { left, right } = range.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return { left: Math.round(left - box.left), right: Math.round(box.right - right) };
    };
    return { english: edgeOf('=HYPERLINK'), arabic: edgeOf('مرحبا') };
  });
  expect(edges).toMatchObject({ english: { left: 0 }, arabic: { right: 0 } });

  await page.getByRole('searchbox').fill('onions SOUP');
  await expect(page.getByRole('status')).toHaveText('Showing 1 of 3');
  await expect(posts.filter({ visible: true })).toHaveText([/Soup for six/]);
  await page.getByRole('searchbox').fill('');
  await page.getByRole('combobox').selectOption({ label: 'Cooking (1)' });
  await expect(page.getByRole('status')).toHaveText('Showing 1 of 3');
  await expect(page.getByRole('heading', { level: 2 }).filter({ visible: true })).toHaveCount(1);
  expect(requests).toEqual([pathToFileURL(saved.path).href]);
  await page.close();

  const before = await facts();
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'ERASE_EVERYTHING' }));
  await expect(panel.getByRole('radio', { name: 'The whole collection (0 posts)' })).toBeVisible();
  expect(await facts()).toEqual([]);
  const [chooser] = await Promise.all([panel.waitForEvent('filechooser'), panel.getByRole('button', { name: 'Choose a file…' }).click()]);
  await chooser.setFiles(backup.path);
  await expect(panel.getByText('Added 3 posts, 0 were already there.')).toBeVisible();
  expect(await facts()).toEqual(before);
  expect(extension.errors).toEqual([]);
});

test('ten thousand posts are saved in a few seconds, and the page reacts meanwhile', async () => {
  await seed(panel, manyPosts(10_000));
  await panel.getByRole('tab', { name: 'Export' }).click();
  for (const kind of ['JSON', 'CSV', 'HTML']) {
    await panel.evaluate(() => {
      const watch = { from: performance.now(), last: performance.now(), longest: 0, isOver: false };
      Object.assign(window, { watch });
      const turn = () => {
        watch.longest = Math.max(watch.longest, performance.now() - watch.last);
        watch.last = performance.now();
        if (!watch.isOver) setTimeout(turn);
      };
      turn();
    });
    const { text } = await save(`Save 10,000 posts as ${kind}`);
    const { total, longest } = await panel.evaluate(() => {
      const { watch } = /** @type {any} */ (window);
      watch.isOver = true;
      return { total: Math.round(watch.last - watch.from), longest: Math.round(watch.longest) };
    });
    console.log(`${kind}: ${total} ms until it was saved, the page was busy for at most ${longest} ms, ${(text.length / 1e6).toFixed(1)} million characters`);
    // On a quiet computer: about 1,000 and 330 ms. Here other browsers work at the same time.
    expect(total).toBeLessThan(15_000);
    expect(longest).toBeLessThan(1500);
  }
  expect(extension.errors).toEqual([]);
});
