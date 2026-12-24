/** What a person reads from the first moment on, until the posts are there. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { itemV3, storedV3 } from '../fixtures/stored-v3.js';
import { startExtension } from './helpers/extension.js';
import { leaveBehind } from './helpers/older.js';

const POSTS = 'the posts';

/** Opens the panel and writes down everything that can be read there, one after the other. @param {Awaited<ReturnType<typeof startExtension>>} extension */
async function watchOpening({ context, root }) {
  const panel = await context.newPage();
  await panel.addInitScript((posts) => {
    const seen = /** @type {string[]} */ ([]);
    Object.assign(window, { seen });
    const read = (/** @type {string} */ selector) => {
      const element = document.querySelector(selector);
      return element && getComputedStyle(element).visibility === 'visible' ? element.textContent : '';
    };
    const look = () => {
      const now = [read('.attention'), read('.welcome h2, .nothing h2, .empty') || (document.querySelector('.card') ? posts : '')].filter(Boolean).join(' | ');
      if (now && now !== seen.at(-1)) seen.push(now);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, POSTS);
  await panel.goto(`${root}panel.html`);
  return { panel, seen: () => panel.evaluate(() => /** @type {any} */ (window).seen) };
}

test('whoever opens the panel right after the update reads that the posts are on their way, and is never taken for somebody new', async () => {
  test.slow();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scrollcollector-opening-'));
  try {
    const stack = Array.from({ length: 5000 }, (_, i) => itemV3({ timestamp: 1798000000000 - i * 60_000, textSnippet: `Post by: Ines Calder (Ferry captain)\n\nNote ${i} from the harbour. ${'The new timetable starts on Monday, and the late boat stays. '.repeat(1 + (i % 25))}` }));
    const startNewer = await leaveBehind(folder, storedV3({ stack }));
    const everything = [];
    for (const milliseconds of [0, 400, 1200]) {
      const newer = await startNewer();
      await new Promise((resolve) => setTimeout(resolve, milliseconds));
      const { panel, seen } = await watchOpening(newer);
      await expect(panel.locator('.card').first()).toBeVisible({ timeout: 30_000 });
      await expect(panel.getByRole('tab', { name: 'Posts' })).toContainText('5,000');
      const words = await seen();
      expect(words.at(-1)).toMatch(POSTS);
      expect(words.filter((text) => /Keep the posts|Nothing collected/.test(text)), `opened after ${milliseconds} ms`).toEqual([]);
      expect(newer.errors).toEqual([]);
      everything.push(...words);
      await newer.stop({ keepProfile: true });
    }
    expect(everything).toContain('Bringing your posts over from the last version… | Your posts are on their way');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the note after an update always shows the way out, and its points can be scrolled with the keyboard', async () => {
  const extension = await startExtension();
  const panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, { type: 'set', name: 'hasNews', value: true });
  const close = panel.getByRole('button', { name: 'Got it' });
  const points = panel.locator('.news li');
  for (const [width, height] of [[320, 600], [420, 600], [900, 800]]) {
    await panel.setViewportSize({ width, height });
    await expect(close, `at ${width} px`).toBeInViewport({ ratio: 1 });
    await panel.locator('.news').evaluate((news) => { news.querySelector('ul').scrollTop = 0; });
    await expect(points.first()).toBeInViewport();
    // The list is only a stop on the way while there is more of it than can be seen.
    const isLonger = await panel.locator('.news ul').evaluate((list) => list.scrollHeight > list.clientHeight);
    expect(isLonger).toBe(width < 900);
    await panel.locator('header button').last().focus();
    await panel.keyboard.press('Tab');
    if (isLonger) {
      await expect(close).not.toBeFocused();
      await panel.keyboard.press('End');
      await expect.poll(() => points.last().evaluate((point) => point.getBoundingClientRect().bottom <= document.querySelector('.news .button').getBoundingClientRect().top)).toBe(true);
      await panel.keyboard.press('Tab');
    }
    await expect(close).toBeFocused();
  }
  await close.click();
  await expect(panel.locator('.news')).toHaveCount(0);
  expect(extension.errors).toEqual([]);
  await extension.stop();
});

test('whoever is new reads about an older version at no moment', async () => {
  const extension = await startExtension();
  const { panel, seen } = await watchOpening(extension);
  await expect(panel.getByRole('heading', { name: 'Keep the posts that match your words' })).toBeVisible();
  expect((await seen()).filter((text) => !/^Opening your collection…$|^Keep the posts/.test(text))).toEqual([]);
  await extension.stop();
});
