// @vitest-environment happy-dom
/** The frame of the panel: what stands before, above and between its pages. */
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MESSAGE } from '../lib/messages.js';
import { App } from '../panel/App.jsx';
import { Store } from '../panel/store.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  render(null, document.body);
  vi.restoreAllMocks();
});

const readExtensionFile = async (path) => new Response(await readFile(path));

/** The whole panel with the real worker behind it. @param {object} settings   what is stored already */
async function open(settings, openFile = readExtensionFile) {
  const { browser } = createFakeBrowser({ stored: { settings } });
  const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
  await app.start();
  const listeners = [];
  browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const store = new Store({ browser: { ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage: (message) => send(app, message) } }, openFile });
  await store.open();
  await act(() => render(<App store={store} />, document.body));
  /** Another state of the worker. */
  const report = (status) => act(() => {
    store.status = { ...store.status, ...status };
    store.changed();
  });
  return { store, report };
}

const button = (name) => [...document.querySelectorAll('button')].find((element) => element.textContent.trim() === name);
const press = (name) => act(() => button(name).click());
const alert = () => document.querySelector('[role="alert"]')?.textContent;
const tabs = () => document.querySelectorAll('[role="tab"]').length;
const until = (check) => vi.waitFor(check, { interval: 5 });
const postsTab = () => document.getElementById('tab-posts');

it('asks whoever is new to begin, and then leads to the posts', async () => {
  await open({});
  expect([tabs(), button('Collecting')]).toEqual([0, undefined]);
  await press('Collect everything for now');
  await until(() => expect(document.activeElement).toBe(postsTab()));
  expect([tabs(), button('Collecting')]).toEqual([4, expect.anything()]);
});

it('shows after an update what is different, above everything else, until that was read', async () => {
  const { store } = await open({ hasStarted: true, hasNews: true });
  expect([tabs(), document.querySelector('.news').textContent.includes('Nothing you type is read.')]).toEqual([4, true]);
  await press('Got it');
  await until(() => expect(document.activeElement).toBe(postsTab()));
  expect([document.querySelector('.news'), store.settings.hasNews]).toEqual([null, false]);
});

it('names an update that is under way or has failed, and asks nobody to begin meanwhile', async ({ onTestFinished }) => {
  const writing = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => writing.mockRestore());
  const { store, report } = await open({});
  await report({ upgrade: { state: 'running', error: '' } });
  expect([tabs(), document.querySelector('.attention').textContent]).toEqual([4, 'Bringing your posts over from the last version…']);
  const failure = 'There is no free space left. Nothing was deleted; it is tried again when the browser starts.';
  await report({ upgrade: { state: 'failed', error: 'There is no free space left.' } });
  expect([tabs(), alert()]).toEqual([4, failure]);
  await act(() => store.change({ type: 'set', name: 'hasStarted', value: true }));
  expect(button('Collecting'), 'nothing is collected').toBe(undefined);
  await act(() => store.fail(new Error('IO error: 000005.ldb')));
  expect(alert()).toBe(failure);
});

it('says in plain words that the collection cannot be opened', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  await open({ hasStarted: true }, () => Promise.reject(new Error('IO error: 000005.ldb')));
  expect(alert()).toMatch(/^Your collection could not be opened\. Close this panel and open it again\./);
  expect(alert()).not.toContain('000005');
  expect(logged).toHaveBeenCalled();
});

it('says that the model does not work, and what that means', async () => {
  const { report } = await open({ hasStarted: true });
  await report({ model: { state: 'failed', error: 'A file of the extension is missing.' } });
  expect(alert()).toBe('A file of the extension is missing. New posts are not compared with your prompts until it works.');
});

it('keeps the other pages when one cannot be drawn, and tries it again when it is opened again', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { store } = await open({ hasStarted: true });
  await act(() => store.command(MESSAGE.RESTORE_POSTS, { posts: [{ key: 'x:1', site: 'x.com', url: '', author: 'Ada', authorUrl: '', text: 'robots', at: 5, ad: false }] }));
  await until(() => expect(document.querySelectorAll('.card')).toHaveLength(1));
  const [post] = store.posts;
  const { at } = post;
  await act(() => {
    Object.assign(post, { at: 'nonsense' });
    store.choose({ words: 'r' });
  });
  expect(document.querySelector('#page-posts').textContent).toMatch(/^This page cannot be shown\./);
  expect(logged).toHaveBeenCalled();
  await press('Settings');
  expect(button('Erase everything…') ?? document.querySelector('#page-settings').textContent).toBeTruthy();
  Object.assign(post, { at });
  await act(() => postsTab().click());
  expect(document.querySelectorAll('.card')).toHaveLength(1);
});

it('draws a page that nobody sees when it is opened again, and not before', async () => {
  const { store } = await open({ hasStarted: true });
  const titles = () => [...document.querySelectorAll('.prompts-list h3')].map(({ textContent }) => textContent);
  await press('Prompts');
  await press('Posts0');
  await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
  expect(titles()).toEqual([]);
  await press('Prompts');
  expect(titles()).toEqual(['robots']);
});
