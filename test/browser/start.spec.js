/** What a person has right after installing the extension. What each page of the panel does is tested beside it. */
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';

const PROMPT = 'restaurants and good food';

/** @type {Awaited<ReturnType<typeof startExtension>>} */
let extension;

test.beforeEach(async () => {
  extension = await startExtension();
});
test.afterEach(() => extension.stop());

test('every page of the panel opens without an error, and nothing is asked from the internet', async () => {
  const asked = /** @type {string[]} */ ([]);
  await extension.context.route(/^(https?|wss?):/, (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  const panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, { type: 'add-prompt', prompt: { id: 'first', text: PROMPT } });
  const tabs = panel.getByRole('tab');
  await expect(tabs).toHaveText([/^Posts/, 'Prompts', 'Export', 'Settings']);
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(panel.getByRole('tabpanel')).not.toBeEmpty();
  }
  expect(extension.errors).toEqual([]);
  expect(asked).toEqual([]);

  // It would have been noticed.
  await extension.worker.evaluate(() => fetch('https://example.com/').catch(() => {}));
  expect(asked).toEqual(['https://example.com/']);
});

test('the model in the package reads a prompt, and does so again after Chrome has stopped the worker', async () => {
  const panel = await extension.openPanel();
  const read = () => panel.evaluate((text) => chrome.runtime.sendMessage({ type: 'READ_PROMPT', text }), PROMPT);
  const first = await read();
  expect(first).toMatchObject({ ok: true, familiar: true });
  expect(first.vector).toHaveLength(384);

  const session = await extension.context.newCDPSession(panel);
  await session.send('ServiceWorker.enable');
  const isStopped = new Promise((resolve) => session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
    if (versions.some(({ runningStatus }) => runningStatus === 'stopped')) resolve(true);
  }));
  await session.send('ServiceWorker.stopAllWorkers');
  await isStopped;
  expect(await read()).toEqual(first);
});
