/** The first start in a real browser: what is said before anything is read, and that only a button starts it. */
import { expect, test as base } from '@playwright/test';
import { startExtension } from './helpers/extension.js';

const test = base.extend({
  extension: async ({}, use) => {
    const extension = await startExtension({ viewport: { width: 360, height: 600 } });
    await use(extension);
    const { errors } = extension;
    await extension.stop();
    expect(errors).toEqual([]);
  },
  panel: async ({ extension }, use) => use(await extension.openPanel())
});

const settingsOf = (panel) => panel.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
/** What a page of a default site is told when it asks whether it may be read. */
const mayReadPages = (extension) => extension.worker.evaluate(() => new Promise((resolve) => {
  chrome.runtime.onMessage.dispatch({ type: 'PAGE_READY' }, { id: chrome.runtime.id, url: 'https://news.ycombinator.com/', origin: 'https://news.ycombinator.com', tab: { id: 1 } }, resolve);
}));

test('everything is said on one screen, and nothing is read or chosen before a button is pressed', async ({ extension, panel }) => {
  const start = panel.getByRole('button', { name: 'Start collecting' });
  await expect(start).toBeVisible();
  const facts = await panel.getByRole('listitem').all();
  expect(facts).toHaveLength(4);
  for (const part of [panel.getByRole('heading', { name: 'Keep the posts that match your words' }), ...facts, panel.getByRole('textbox'), panel.getByText('Nothing is read until you press a button below.'), start, panel.getByRole('button', { name: 'Collect everything for now' })]) await expect(part).toBeInViewport({ ratio: 1 });
  expect(await panel.evaluate(() => document.querySelectorAll('input, [aria-checked], [aria-pressed]').length)).toBe(0);
  expect(await settingsOf(panel)).toBeUndefined();
  expect(await mayReadPages(extension)).toEqual({ ok: true, enabled: false });

  await panel.getByRole('button', { name: 'Collect everything for now' }).click();
  await expect(panel.getByRole('tab', { name: 'Posts' })).toBeFocused();
  expect(await settingsOf(panel)).toMatchObject({ hasStarted: true, prompts: [] });
  expect(await mayReadPages(extension)).toEqual({ ok: true, enabled: true });
});

test('an example fills the box, Enter does not start, and the button starts with exactly these words', async ({ panel }) => {
  const box = panel.getByRole('textbox', { name: 'What are you looking for?' });
  await panel.getByRole('button', { name: 'Start collecting' }).click();
  await expect(panel.getByRole('alert')).toHaveText('Write what you are looking for.');
  await expect(box).toBeFocused();

  await panel.getByRole('button', { name: 'Places to visit' }).click();
  await expect(box).toHaveValue('Places to visit');
  await expect(box).toBeFocused();
  await expect(panel.getByRole('alert')).toBeEmpty();
  await panel.keyboard.type(' in Spain');
  await panel.keyboard.press('Enter');
  await expect(box).toHaveValue('Places to visit in Spain\n');
  expect(await settingsOf(panel)).toBeUndefined();

  await panel.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Start collecting' })).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Start collecting' })).toHaveAccessibleDescription(/By pressing it you agree to the above/);
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('tab', { name: 'Posts' })).toBeFocused();
  expect((await settingsOf(panel)).prompts).toMatchObject([{ text: 'Places to visit in Spain', enabled: true, collects: true }]);

  await panel.getByRole('tab', { name: 'Prompts' }).click();
  await expect(panel.getByText('Posts that match “Places to visit in Spain” are collected.')).toBeVisible();
  await expect(box).toHaveValue('');
});

test('words that were begun are not lost when the panel is closed or everything is collected first', async ({ extension, panel }) => {
  await panel.getByRole('textbox', { name: 'What are you looking for?' }).fill('concerts in');
  await panel.close();
  const again = await extension.openPanel();
  await expect(again.getByRole('textbox', { name: 'What are you looking for?' })).toHaveValue('concerts in');
  await again.getByRole('button', { name: 'Collect everything for now' }).click();
  await again.getByRole('tab', { name: 'Prompts' }).click();
  await expect(again.getByText('No prompt collects, so every post you scroll past is collected.')).toBeVisible();
  await expect(again.getByRole('textbox', { name: 'What are you looking for?' })).toHaveValue('concerts in');
});
