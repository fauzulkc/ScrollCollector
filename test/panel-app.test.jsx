// @vitest-environment happy-dom
/** The frame of the panel: what stands before, above and between its pages. */
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerOf, transact } from '../lib/collection/database.js';
import { MESSAGE } from '../lib/messages.js';
import { App } from '../panel/App.jsx';
import { Store } from '../panel/store.js';
import { createApp } from '../worker/app.js';
import { configurationV3, itemV3, storedV3 } from './fixtures/stored-v3.js';
import { createFakeBrowser, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  Object.defineProperty(navigator, 'storage', { value: { estimate: async () => ({ usage: 0 }) }, configurable: true });
});
afterEach(() => {
  render(null, document.body);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const readExtensionFile = async (path) => new Response(await readFile(path));

/** A panel and the real worker behind it. Neither has been started. @param {object} stored   what is on the disk already */
function connect(stored, openFile = readExtensionFile) {
  const { browser } = createFakeBrowser({ stored });
  const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
  const listeners = [];
  browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const runtime = { ...browser.runtime, getManifest: () => ({ version: '0.12.0' }), onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage: async (message) => structuredClone(await send(app, message)) };
  const store = new Store({ browser: { ...browser, runtime }, openFile });
  return { app, browser, store };
}

/** The whole panel, some time after the worker has started. @param {object} settings   what is stored already */
async function open(settings, openFile) {
  const { app, store } = connect({ settings }, openFile);
  await app.start();
  await store.open();
  await act(() => render(<App store={store} />, document.body));
  /** Another state of the worker. */
  const report = (status) => act(() => {
    store.status = { ...store.status, ...status };
    store.changed();
  });
  /** Replaces a stored post, as no part of the extension would, and lets the panel know. @param {string} text   of the post */
  const damage = (text, changes) => act(async () => {
    await transact(app.database, ['posts'], 'readwrite', async (transaction) => {
      const posts = transaction.objectStore('posts');
      const post = (await answerOf(posts.getAll())).find((one) => one.text === text);
      posts.put({ ...post, ...changes });
      app.tell({ type: MESSAGE.CHANGED, rows: [post.row] });
    });
    await store.last;
  });
  return { store, report, damage };
}

const button = (name) => [...document.querySelectorAll('button')].find((element) => element.textContent.trim() === name);
const press = (name) => act(() => button(name).click());
const alert = () => document.querySelector('[role="alert"]')?.textContent;
const tabs = () => document.querySelectorAll('[role="tab"]').length;
const until = (check) => vi.waitFor(check, { interval: 5 });
const postsTab = () => document.getElementById('tab-posts');
/** What a person reads first: the line above the pages, and what stands in the middle. */
const read = () => [document.querySelector('.attention')?.textContent, document.querySelector('.welcome h2, .nothing h2, .empty')?.textContent ?? (document.querySelector('.card') ? 'the posts' : undefined)].filter(Boolean);
/** Everything a person has read from now on, one after the other. */
function watch() {
  const seen = [read().join(' | ')];
  new MutationObserver(() => {
    const now = read().join(' | ');
    if (now !== seen.at(-1)) seen.push(now);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  return seen;
}
const OPENING = 'Opening your collection…';
const BRINGING = 'Bringing your posts over from the last version…';

it('asks whoever is new to begin, and then leads to the posts', async () => {
  await open({});
  expect([tabs(), button('Collecting')]).toEqual([0, undefined]);
  await press('Collect everything for now');
  await until(() => expect(document.activeElement).toBe(postsTab()));
  expect([tabs(), button('Collecting')]).toEqual([4, expect.anything()]);
});

it('asks nobody to begin before the worker has said whether there are posts of an older version', async () => {
  const { app, store } = connect({});
  await act(() => render(<App store={store} />, document.body));
  const seen = watch();
  const opening = store.open();
  await until(() => expect(store.state).toBe('open'));
  await act(() => {});
  expect([read(), tabs()]).toEqual([[OPENING], 4]);
  await app.start();
  await opening;
  await until(() => expect(document.querySelector('.welcome')).toBeTruthy());
  // Its first word is always that it is looking for older posts. That is over before anybody can read it (.opening).
  expect(seen).toEqual([OPENING, `${BRINGING} | Your posts are on their way`, 'Keep the posts that match your words']);
});

describe('right after the update', () => {
  /** The worker stands still before it reads the old list, until it may go on. */
  function connectSlowly(stored) {
    const connected = connect(stored);
    const { local } = connected.browser.storage;
    const { get } = local;
    let goOn;
    const mayGoOn = new Promise((resolve) => { goOn = resolve; });
    local.get = async (keys) => {
      if (Array.isArray(keys) && keys.includes('stack')) await mayGoOn;
      return get(keys);
    };
    return { ...connected, goOn };
  }

  it('says that the posts are being brought over, and then shows them', async () => {
    const { app, store, goOn } = connectSlowly(storedV3({ stack: [itemV3(), itemV3()] }));
    await act(() => render(<App store={store} />, document.body));
    const seen = watch();
    app.start();
    const opening = store.open();
    await until(() => expect(read()).toEqual([BRINGING, 'Your posts are on their way']));
    expect([document.querySelector('.tab-count'), button('Collecting')], 'nothing is counted or collected yet').toEqual([null, undefined]);
    goOn();
    await opening;
    await until(() => expect(document.querySelectorAll('.card')).toHaveLength(2));
    await until(() => expect(read()).toEqual(['the posts']));
    expect([store.settings.hasStarted, postsTab().textContent, seen.filter((text) => /Keep the posts|Nothing collected/.test(text))]).toEqual([true, 'Posts2', []]);
  });

  it('knows who had the last version, also when no post was in it', async () => {
    const { app, store, goOn } = connectSlowly({ configuration: configurationV3(), stack: [] });
    await act(() => render(<App store={store} />, document.body));
    const seen = watch();
    app.start();
    store.open();
    await until(() => expect(store.state).toBe('open'));
    goOn();
    await until(() => expect(read()).toEqual(['Nothing collected yet']));
    expect(seen.filter((text) => text.includes('Keep the posts'))).toEqual([]);
  });

  it('has the posts at once when the worker was faster', async () => {
    const { app, store } = connect(storedV3({ stack: [itemV3()] }));
    await app.start();
    await act(() => render(<App store={store} />, document.body));
    const seen = watch();
    await store.open();
    await until(() => expect(document.querySelectorAll('.card')).toHaveLength(1));
    expect(seen).toEqual([OPENING, 'the posts']);
  });
});

it('says so when it takes unusually long to open the collection', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { store } = connect({ settings: { hasStarted: true } }, () => new Promise(() => {}));
  await act(() => render(<App store={store} />, document.body));
  store.open();
  await act(() => vi.advanceTimersByTime(5000));
  expect([read(), alert()]).toEqual([[OPENING], undefined]);
  await act(() => vi.advanceTimersByTime(5000));
  expect(alert()).toBe('Opening your collection takes unusually long. Close this panel and open it again. If that does not help, restart the browser.');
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
  const failure = 'There is no free space left. Nothing was deleted, and it is tried again by itself.';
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

/** Posts on the disk. @param {Store} store @param {...string} texts */
const restore = (store, ...texts) => act(() => store.command(MESSAGE.RESTORE_POSTS, { posts: texts.map((text, i) => ({ key: `x:${text}`, site: 'x.com', url: '', author: 'Ada', authorUrl: '', text, at: 5 + i, ad: false })) }));

it('shows every other post when one cannot be drawn, and that one can be removed', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { store, damage } = await open({ hasStarted: true });
  await restore(store, 'robots', 'gardens', 'music');
  await until(() => expect(document.querySelectorAll('.card')).toHaveLength(3));
  const texts = () => [...document.querySelectorAll('.card .text')].map(({ textContent }) => textContent);
  await damage('gardens', { at: 'nonsense' });
  await until(() => expect(texts().sort()).toEqual(['music', 'robots']));
  expect(document.querySelector('[aria-label="Post that cannot be shown"]').textContent).toMatch(/^This post cannot be shown\. The others are not affected/);
  expect(logged).toHaveBeenCalled();

  // As soon as it can be drawn, it is.
  await damage('gardens', { at: 6 });
  await until(() => expect(texts()).toEqual(['music', 'gardens', 'robots']));
  await damage('gardens', { at: 'nonsense' });
  await until(() => expect(button('Remove it')).toBeTruthy());
  await press('Remove it');
  await until(() => expect(document.querySelectorAll('.card')).toHaveLength(2));
});

it('keeps the pages that save and erase when nothing can be worked out about the posts, and tries again', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { store } = await open({ hasStarted: true });
  await restore(store, 'robots', 'gardens');
  await until(() => expect(document.querySelectorAll('.card')).toHaveLength(2));
  const working = vi.spyOn(Store.prototype, 'study', 'get').mockImplementation(() => { throw new Error('one post too strange'); });
  await act(() => store.choose({ words: 'robots' }));
  expect([tabs(), document.querySelector('.tab-count')]).toEqual([4, null]);
  expect(document.querySelector('#page-posts').textContent).toBe('This page cannot be shown. Nothing was deleted, and you can save your posts on the Export page. Close this panel and open it again.');
  expect(logged).toHaveBeenCalled();

  await press('Settings');
  expect(button('Erase everything')).toBeTruthy();
  await press('Export');
  const saved = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:saved');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await press('Save all 2 posts');
  await until(() => expect(saved).toHaveBeenCalled());
  const { posts } = JSON.parse(await saved.mock.calls[0][0].text());
  expect(posts.map(({ text }) => text).sort()).toEqual(['gardens', 'robots']);

  working.mockRestore();
  await press('Posts');
  expect(document.querySelectorAll('.card')).toHaveLength(1);
});

it('says in the header whether anything is collected, and what is in the way', async () => {
  const { store, report } = await open({ hasStarted: true, prompts: [{ id: 'p', name: '', text: 'robots', enabled: true, collects: true }] });
  const state = () => document.getElementById('reading-state').textContent;
  const collectingLine = () => document.querySelector('.collecting')?.textContent;
  const attention = () => document.querySelector('.attention')?.textContent;
  expect([state(), document.querySelector('.dot').className, collectingLine(), attention()]).toEqual(['Collecting', 'dot is-on', 'Collecting posts that match robots', undefined]);

  await report({ model: { state: 'failed', error: 'A file of the extension is missing.' } });
  expect([state(), document.querySelector('.dot').className, collectingLine()]).toEqual(['Not collecting', 'dot', undefined]);
  // Without a prompt every post is collected, and that needs no model.
  await act(() => store.change({ type: 'edit-prompt', id: 'p', collects: false }));
  expect(state()).toBe('Collecting');
  await act(() => store.change({ type: 'edit-prompt', id: 'p', collects: true }));
  await report({ model: { state: 'ready', error: '' } });
  expect(state()).toBe('Collecting');

  await report({ storeError: 'The last posts could not be stored.' });
  expect([state(), collectingLine(), alert()]).toEqual(['Not collecting', undefined, 'The last posts could not be stored. Nothing was deleted, and it is tried again by itself.']);
  await report({ storeError: '' });
  expect([state(), attention()]).toEqual(['Collecting', undefined]);

  for (const { host } of store.settings.sites) await act(() => store.change({ type: 'set-site', host, enabled: false }));
  expect([state(), collectingLine(), attention()]).toEqual(['Not collecting', undefined, 'No site is switched on, so nothing is collected. Choose sites']);
  await press('Choose sites');
  expect(document.getElementById('tab-settings').getAttribute('aria-selected')).toBe('true');
  await act(() => store.change({ type: 'set-site', host: 'x.com', enabled: true }));
  expect([state(), attention()]).toEqual(['Collecting', undefined]);

  // The button keeps the focus when somebody goes on although something else is in the way.
  await press('Collecting');
  await until(() => expect(state()).toBe('Paused'));
  document.getElementById('reading-state').focus();
  await report({ upgrade: { state: 'failed', error: 'There is no free space left.' } });
  await press('Paused');
  await until(() => expect(state()).toBe('Not collecting'));
  expect(document.activeElement.id).toBe('reading-state');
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
