/** Messages that offer to take something back, in the real browser: how many can be answered, and whom Ctrl+Z belongs to. */
import { expect, test as base } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';

/** `open`: starts with these prompts and posts. */
const test = base.extend({
  extension: async ({}, use) => {
    const extension = await startExtension({ viewport: { width: 420, height: 900 } });
    await use(extension);
    const { errors } = extension;
    await extension.stop();
    expect(errors).toEqual([]);
  },
  open: async ({ extension }, use) => {
    await use(async ({ prompts = [], posts = [] } = {}) => {
      const panel = await extension.openPanel();
      await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...prompts.map((prompt) => ({ type: 'add-prompt', prompt })));
      await seed(panel, posts);
      await expect(panel.locator('.tab-count')).toHaveText(/\d/);
      return panel;
    });
  }
});

const listed = (panel) => panel.locator('.tab-count');
const messages = (panel) => panel.locator('.notice > span');
const newPrompt = (panel) => panel.getByRole('form', { name: 'New prompt' }).getByRole('textbox', { name: 'What are you looking for?' });

/** Removes the first posts of the list with the keyboard, as fast as the panel lets go of them. */
async function removeFirst(panel, count) {
  const before = Number(await listed(panel).textContent());
  await panel.locator('.card').first().focus();
  for (let i = 1; i <= count; i++) {
    await panel.keyboard.press('Delete');
    await expect(listed(panel)).toHaveText(String(before - i));
  }
}

test('four quick removals can all be taken back, although only two messages fit', async ({ open }) => {
  const panel = await open({ posts: manyPosts(30) });
  const first = await panel.locator('.card').first().getAttribute('aria-describedby');
  await removeFirst(panel, 4);
  await expect(messages(panel)).toHaveText([/^Removed the post by /, /^Removed the post by /]);
  for (const left of ['27', '28', '29', '30']) {
    await panel.keyboard.press('Control+z');
    await expect(listed(panel)).toHaveText(left);
  }
  await expect(messages(panel)).toHaveCount(0);
  await panel.keyboard.press('Home');
  await expect(panel.locator('.card').first()).toHaveAttribute('aria-describedby', first);
});

test('taking posts back leaves the words in the search box alone', async ({ open }) => {
  const panel = await open({ posts: manyPosts(30) });
  const search = panel.getByRole('searchbox');
  await search.pressSequentially('garden', { delay: 10 });
  const found = Number(await listed(panel).textContent());
  expect(found).toBeGreaterThan(3);
  await removeFirst(panel, 3);

  await panel.keyboard.press('Control+z');
  await expect(listed(panel)).toHaveText(String(found - 2));
  await expect(search).toHaveValue('garden');
  // Also in the box itself, as long as nothing was written there since.
  await search.focus();
  await panel.keyboard.press('Control+z');
  await expect(listed(panel)).toHaveText(String(found - 1));
  await expect(search).toHaveValue('garden');

  // Words that are newer than the message are taken back first, by the browser.
  await panel.keyboard.press('End');
  await panel.keyboard.type(' wait');
  await expect(search).toHaveValue('garden wait');
  await panel.keyboard.press('Control+z');
  await expect(search).not.toHaveValue('garden wait');
  await expect(messages(panel)).toHaveCount(1);
  await search.fill('garden');
  await expect(listed(panel)).toHaveText(String(found - 1));
  await panel.locator('.card').first().focus();
  await panel.keyboard.press('Control+z');
  await expect(listed(panel)).toHaveText(String(found));
  await expect(search).toHaveValue('garden');
});

test('Ctrl+Z brings back what the message says, although the panel put the focus into an empty box', async ({ open }) => {
  const panel = await open({ prompts: [{ id: 'music', text: 'music' }], posts: manyPosts(5) });
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  const titles = panel.locator('.prompts-list h3');
  await panel.getByRole('button', { name: 'Remove “music”' }).focus();
  await panel.keyboard.press('Enter');
  await expect(messages(panel)).toHaveText(/^“music” was removed\./);
  await expect(titles).toHaveCount(0);
  await expect(newPrompt(panel)).toBeFocused();
  await panel.keyboard.press('Control+z');
  await expect(titles).toHaveText(['music']);
  await expect(messages(panel)).toHaveCount(0);

  await newPrompt(panel).click();
  await panel.keyboard.type('night trains');
  await panel.getByRole('button', { name: 'Cancel your new prompt' }).click();
  await expect(newPrompt(panel)).toHaveValue('');
  await expect(newPrompt(panel)).toBeFocused();
  await expect(messages(panel)).toHaveText(['Your new prompt was not saved.']);
  await panel.keyboard.press('Control+z');
  await expect(newPrompt(panel)).toHaveValue('night trains');
  await expect(messages(panel)).toHaveCount(0);
});
