/** How one gets around on the Posts page: the row of prompts, the lists under the main one, back to the top, and the focus. */
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { seed } from './helpers/seed.js';

const SUBJECT = 'remote jobs for designers';
const KINDS = ['remote', 'freelance', 'part-time', 'senior', 'junior', 'well paid', 'permanent', 'contract', 'startup', 'agency'];
const PEOPLE = ['designers', 'product designers', 'web designers', 'graphic designers', 'design leads'];
/** Fifty prompts of somebody who looks for a job: most posts match many of them. The first one is SUBJECT. */
const FIFTY = Array.from({ length: 50 }, (_, i) => ({ type: 'add-prompt', prompt: { id: `wish-${i}`, name: `Wish ${i}`, text: `${KINDS[i % KINDS.length]} jobs for ${PEOPLE[Math.floor(i / KINDS.length)]}`, collects: true } }));

/** Posts of the last days, the newest one with the highest number. @param {string} name @param {number} count @param {number} cosine how close they are to SUBJECT @param {object} [more] */
const some = (name, count, cosine, more) => Array.from({ length: count }, (_, i) => ({ text: `${name} ${i}. ${'We are looking for somebody. '.repeat(i % 7)}`, at: Date.now() - (count - i) * 60 * 60_000, like: { prompt: SUBJECT, cosine }, ...more }));

/** @type {Awaited<ReturnType<typeof startExtension>>} */
let extension;
/** @type {import('@playwright/test').Page} */
let panel;

/** @param {object[]} changes @param {import('./helpers/seed.js').SeedPost[]} posts */
async function open(changes, posts) {
  extension = await startExtension();
  panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...changes);
  await seed(panel, posts);
  await panel.locator('.card').first().waitFor();
}
test.afterEach(async () => {
  const errors = extension.errors;
  await extension.stop();
  expect(errors).toEqual([]);
});

const settled = () => panel.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))); }));
const card = (text) => panel.locator('.card', { hasText: text });
const isInList = () => panel.evaluate(() => document.querySelector('.cards').contains(document.activeElement));
const pill = (name) => panel.getByRole('toolbar', { name: 'Prompts' }).getByRole('button', { name });
/** Removes posts, as another window would. @param {string} [beginning] of their texts */
const removeElsewhere = (beginning = '') => panel.evaluate(async (start) => {
  const database = await new Promise((resolve) => { const opening = indexedDB.open('scrollcollector'); opening.onsuccess = () => resolve(opening.result); });
  const all = await new Promise((resolve) => { const asking = database.transaction('posts').objectStore('posts').getAll(); asking.onsuccess = () => resolve(asking.result); });
  database.close();
  await chrome.runtime.sendMessage({ type: 'REMOVE_POSTS', rows: all.filter(({ text }) => text.startsWith(start)).map(({ row }) => row) });
}, beginning);

test('the chosen prompt is in view wherever it was chosen, and however wide the panel is', async () => {
  await open(FIFTY, some('Offer', 30, 0.8));
  /** The chosen pill, and how much room there is between it and both ends of the row. */
  const chosen = () => panel.evaluate(() => {
    const row = document.querySelector('.pills').getBoundingClientRect();
    const element = document.querySelector('.pill[aria-pressed="true"]');
    const box = element.getBoundingClientRect();
    return { name: element.firstChild.textContent + (element.querySelector('.prompt-name')?.textContent ?? ''), before: box.left - row.left, after: row.right - box.right };
  });
  /** @param {string} name @param {number} least so much of what is beside it can be seen */
  const isSeen = (name, least = 20) => expect.poll(async () => {
    const { name: found, before, after } = await chosen();
    return found === name && before >= least && after >= least;
  }, `${name} is in view`).toBe(true);

  await isSeen('All ', 0);
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  await panel.getByRole('button', { name: /Open the posts of “Wish 44”/ }).click();
  await isSeen('Wish 44');
  await panel.setViewportSize({ width: 320, height: 800 });
  await isSeen('Wish 44');

  // Another window puts the prompts in another order, while this one shows another page and while it shows this one.
  await panel.getByRole('tab', { name: 'Export' }).click();
  await extension.change(panel, { type: 'move-prompt', id: 'wish-44', to: 9 });
  await panel.getByRole('tab', { name: 'Posts' }).click();
  await isSeen('Wish 44');
  await extension.change(panel, { type: 'move-prompt', id: 'wish-44', to: 30 });
  await isSeen('Wish 44');

  // Nobody moves the row while somebody looks through it.
  const row = panel.getByRole('toolbar', { name: 'Prompts' });
  await row.evaluate((element) => { element.scrollLeft = 200; });
  const text = await panel.locator('.card .text').first().textContent();
  await removeElsewhere(text);
  await expect(card(text)).toHaveCount(0);
  await settled();
  expect(await row.evaluate((element) => element.scrollLeft)).toBe(200);
  await pill(/^All/).click();
  await isSeen('All ', 0);
});

test('a post that matches dozens of prompts names a few of them, and the page stays small', async () => {
  await open(FIFTY, some('Offer', 200, 0.85));
  for (const width of [420, 900, 1400]) {
    await panel.setViewportSize({ width, height: 900 });
    for (const place of [0, 12_000]) {
      await panel.locator('.posts').evaluate((scroller, top) => { scroller.scrollTop = top; }, place);
      await settled();
      const { nodes, most } = await panel.evaluate(() => ({ nodes: document.querySelectorAll('*').length, most: Math.max(...[...document.querySelectorAll('.card')].map((element) => element.querySelectorAll('.chip').length)) }));
      console.log(`fifty prompts, ${width} px, ${place} px down: ${nodes} nodes`);
      expect(nodes, `nodes at ${width} px`).toBeLessThan(3000);
      expect(most).toBe(6);
    }
  }
  await panel.setViewportSize({ width: 420, height: 800 });
  await panel.locator('.posts').evaluate((scroller) => { scroller.scrollTop = 0; });
  await settled();
  // What can be seen and what the button counts is all there is.
  const first = panel.locator('.card').first();
  const seen = await first.locator('.chips').evaluate(({ children }) => [...children].filter((chip) => chip.offsetTop === children[0].offsetTop).length);
  const more = Number((await first.locator('.more-chips').textContent()).slice(1));
  await first.getByRole('button', { name: `${more} more prompts` }).click();
  await expect(first.locator('.chip')).toHaveCount(seen + more);
  expect(seen + more).toBeGreaterThan(20);
  await expect(first.locator('.more-chips')).toHaveCount(0);
});

test('what waits below the list is one press away, and so is the top', async () => {
  await open([FIFTY[0]], [...some('Earlier', 47, 0), ...some('Perhaps', 4, 0.6, { collected: false }), ...some('Offer', 400, 0.72)]);
  const below = panel.getByRole('group', { name: 'Below the list' }).getByRole('button');
  const toTop = panel.getByRole('button', { name: 'Back to the top' });
  const boxOf = async (selector) => panel.locator(selector).last().evaluate((element) => element.getBoundingClientRect().toJSON());
  await expect(below).toHaveText(['4 possible matches', '47 collected earlier']);
  await expect(toTop).toHaveCount(0);

  await below.first().press('Enter');
  const possible = panel.getByRole('button', { name: /^Possible matches \(4\)/ });
  await expect(possible).toBeFocused();
  await expect(possible).toHaveAttribute('aria-expanded', 'true');
  await expect(panel.getByText('They are kept for 14 days at most.')).toBeInViewport();
  await expect(card('Perhaps 3.')).toBeInViewport({ ratio: 0.9 });
  await panel.keyboard.press('ArrowDown');
  await expect(card('Perhaps 3.')).toBeFocused();

  // The button has a line of its own: it covers no card, and no message covers it.
  await panel.keyboard.press('Delete');
  await expect(panel.locator('.notice')).toBeVisible();
  await settled();
  const [list, line, message] = [await boxOf('.posts'), await boxOf('.to-top'), await boxOf('.notice')];
  expect(list.bottom).toBeLessThanOrEqual(line.top);
  expect(message.bottom).toBeLessThanOrEqual(line.top);
  expect(line.bottom).toBeLessThanOrEqual(800);

  await toTop.click();
  const first = card('Offer 399.');
  await expect(first).toBeFocused();
  await expect(panel.getByRole('searchbox')).toBeInViewport();
  await expect(toTop).toHaveCount(0);
  await panel.keyboard.press('ArrowDown');
  await expect(card('Offer 398.')).toBeFocused();

  await below.last().click();
  await expect(panel.getByRole('button', { name: /^47 collected earlier/ }).last()).toBeFocused();
  await expect(card('Earlier 46.')).toBeInViewport({ ratio: 0.9 });

  // It is only there when somebody has gone far, and what is not there is not offered.
  for (const [windows, isThere] of [[1.9, 0], [2.3, 1], [1.8, 0]]) {
    await panel.locator('.posts').evaluate((scroller, times) => { scroller.scrollTop = times * scroller.clientHeight; }, windows);
    await expect(toTop, `${windows} windows down`).toHaveCount(isThere);
  }
  await panel.locator('.posts').evaluate((scroller) => { scroller.scrollTop = 0; });
  await panel.getByRole('searchbox').fill('offer');
  await expect(below).toHaveCount(0);
});

test('the focus stays in the panel when another window takes away what had it', async () => {
  await open([FIFTY[0], FIFTY[1]], some('Offer', 30, 0.8));
  await pill(/^Wish 1/).focus();
  await extension.change(panel, { type: 'edit-prompt', id: 'wish-1', enabled: false });
  await expect(pill(/^All/)).toBeFocused();
  await pill(/^Wish 0/).focus();
  await extension.change(panel, { type: 'remove-prompt', id: 'wish-1' }, { type: 'remove-prompt', id: 'wish-0' });
  await expect(panel.getByRole('toolbar', { name: 'Prompts' })).toHaveCount(0);
  await expect(card('Offer 29.')).toBeFocused();

  // A question about posts that are gone when it is answered.
  const question = panel.getByRole('dialog');
  await panel.keyboard.press('End');
  await panel.keyboard.press('ArrowDown');
  await panel.keyboard.press('Enter');
  await expect(question).toContainText('Remove these 30 posts?');
  await removeElsewhere();
  await expect(panel.locator('.tab-count')).toHaveText('0');
  await panel.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  expect(await isInList()).toBe(true);
});

test('somebody who is typing a search goes on to the list when another window has erased all posts', async () => {
  await open([], some('Offer', 3, 0));
  await panel.getByRole('searchbox').focus();
  await removeElsewhere();
  await expect(panel.getByRole('searchbox')).toHaveCount(0);
  await expect.poll(isInList).toBe(true);
});
