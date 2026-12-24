/**
 * The budgets of docs/ARCHITECTURE.md section 2 with as much as a panel can hold: 10,000 posts and 50 prompts.
 * `npm run perf` measures more, on a computer that does nothing else.
 */
import { expect, test } from '@playwright/test';
import { BUDGETS } from '../../scripts/perf/budgets.mjs';
import { OTHER_PROMPTS, SUBJECTS } from '../../scripts/perf/posts.mjs';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';
import { computingOf, expectToKeep, openingTimes } from './helpers/speed.js';

// A trace takes a picture of the whole page before and after everything that is done, and that would be measured too.
test.use({ trace: 'off' });

const TEXTS = [SUBJECTS[0].prompt, ...OTHER_PROMPTS];

/** @type {Awaited<ReturnType<typeof startExtension>>} */
let extension;
/** @type {import('@playwright/test').Page} */
let panel;
/** Every try is another one. */
let tries = 0;

/** @param {number} times @param {() => Promise<number>} measure */
async function repeat(times, measure) {
  const values = [];
  for (; values.length < times; tries++) values.push(await measure());
  return values;
}

/** @param {object} message   to the worker */
const tell = (message) => panel.evaluate(async (given) => {
  const answer = await chrome.runtime.sendMessage(given);
  if (!answer.ok) throw new Error(answer.error);
}, message);

/** When the worker tidied the collection last. It does that a second after a prompt has changed, and answers nobody meanwhile. */
const tidiedAt = () => panel.evaluate(() => new Promise((resolve, reject) => {
  const opening = indexedDB.open('scrollcollector');
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const asking = opening.result.transaction('notes').objectStore('notes').get('tidied');
    asking.onerror = () => reject(asking.error);
    asking.onsuccess = () => {
      opening.result.close();
      resolve(asking.result ?? 0);
    };
  };
}));

test.describe('with 10,000 posts and 50 prompts', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    extension = await startExtension();
    panel = await extension.openPanel();
    await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...TEXTS.map((text, i) => ({ type: 'add-prompt', prompt: { id: `p${i}`, text } })));
    // Every prompt has matches and possible matches of its own.
    await seed(panel, manyPosts(10_000).map((post, i) => ({ ...post, like: { prompt: TEXTS[i % TEXTS.length], cosine: 0.55 + (i % 9) / 36 } })));
    await panel.locator('.card').first().waitFor();
    await expect(panel.locator('.pill')).toHaveCount(TEXTS.length + 1);
  });
  test.afterAll(() => extension.stop());
  test.afterEach(() => expect(extension.errors).toEqual([]));

  test('the panel opens', async () => {
    await expectToKeep('opening', BUDGETS.openingTheMost, () => openingTimes(panel, 5));
  });

  test('a key in the search box is answered', async () => {
    await expectToKeep('one key', BUDGETS.key, async () => {
      await panel.getByRole('searchbox').fill('');
      const times = [];
      for (const key of 'garden wait ferry') times.push(await computingOf(panel, () => panel.keyboard.press(key)));
      return times;
    });
    await panel.getByRole('searchbox').fill('');
  });

  for (const page of ['Posts', 'Prompts', 'Export', 'Settings']) {
    test(`a post that changes is taken in while the ${page} page is shown`, async () => {
      await panel.getByRole('tab', { name: page }).click();
      await tell({ type: 'SET_FAVOURITE', rows: [1], favourite: true }); // the first time, the page is drawn too
      await expectToKeep(`a favourite, ${page}`, BUDGETS.changedPostWithTheMost, () => repeat(9, () => computingOf(panel, () => tell({ type: 'SET_FAVOURITE', rows: [500], favourite: tries % 2 === 0 }))));
      await panel.getByRole('tab', { name: 'Posts' }).click();
    });
  }

  test('a post that arrives is taken in', async () => {
    const count = panel.locator('.tab-count');
    const before = await count.textContent();
    await expectToKeep('an arriving post', BUDGETS.changedPostWithTheMost, () => repeat(9, () => computingOf(panel, () => tell({ type: 'RESTORE_POSTS', posts: [{ key: `u:arrived ${tries}`, site: 'example.com', url: `https://example.com/${tries}`, author: 'New Person', at: Date.now(), text: `Arrived ${tries}: ${TEXTS[tries % TEXTS.length]}` }] }))));
    expect(await count.textContent()).not.toBe(before);
  });

  test('a changed prompt is applied', async () => {
    tries = 0;
    await expectToKeep('a changed prompt', BUDGETS.changedPrompt, () => repeat(5, async () => {
      const from = Date.now();
      const time = await panel.evaluate(async (change) => {
        const count = /** @type {Element} */ (document.querySelector('.tab-count'));
        const before = count.textContent;
        const drawn = new Promise((resolve) => {
          new MutationObserver((_, watcher) => {
            if (count.textContent === before) return;
            watcher.disconnect();
            resolve(performance.now());
          }).observe(count, { childList: true, characterData: true, subtree: true });
        });
        const asked = performance.now();
        await chrome.runtime.sendMessage({ type: 'CHANGE_SETTINGS', change });
        return (await drawn) - asked;
      }, { type: 'edit-prompt', id: `p${tries}`, text: `something that nobody has written about, number ${tries}` });
      await expect.poll(tidiedAt, { timeout: 20_000 }).toBeGreaterThan(from);
      return time;
    }));
  });
});
