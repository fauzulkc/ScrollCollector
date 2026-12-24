import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';

test('the worker reads prompts with the bundled model, and the panel opens without an error', async () => {
  const extension = await startExtension();
  try {
    const panel = await extension.openPanel();
    await panel.getByRole('button', { name: 'Start collecting' }).click();
    await expect(panel.getByRole('tab', { name: 'Posts' })).toBeVisible();
    const first = await panel.evaluate(async () => {
      const from = performance.now();
      const answer = await chrome.runtime.sendMessage({ type: 'READ_PROMPT', text: 'restaurants and good food' });
      return { answer, milliseconds: performance.now() - from };
    });
    expect(first.answer).toMatchObject({ ok: true, familiar: true });
    expect(first.answer.vector).toHaveLength(384);
    console.log(`first prompt after ${Math.round(first.milliseconds)} ms, model included`);
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});
