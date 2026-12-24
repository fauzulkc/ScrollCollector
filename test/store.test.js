import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { MESSAGE } from '../lib/messages.js';
import { Store } from '../panel/store.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, PANEL, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://x.com/home');
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

/** A worker and a panel that talk to each other as in the browser. */
async function startBoth() {
  const { browser } = createFakeBrowser();
  const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
  await app.start();
  const listeners = [];
  const panelBrowser = { ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage: (message) => send(app, message) } };
  browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const store = new Store({ browser: panelBrowser, openFile: async (path) => new Response(await readFile(path)) });
  await store.open();
  const offer = async (...texts) => {
    await send(app, { type: MESSAGE.POSTS, posts: texts.map((text) => ({ key: `x:${text}`, url: '', author: '', authorUrl: '', text, ad: false, image: '' })) }, FEED);
    await store.last;
  };
  const texts = () => store.view.list.map((i) => store.posts[i].text);
  return { app, store, offer, texts };
}

describe('the panel follows the worker', () => {
  it('through collecting, prompts, removal, undo and erasing', async () => {
    const { store, offer, texts } = await startBoth();
    expect(store.state).toBe('open');
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens', 'music');
    expect(texts().sort()).toEqual(['gardens', 'music', 'robots']);

    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } });
    await store.last;
    expect(texts()).toEqual(['robots']);
    expect(store.view.earlier).toHaveLength(2);

    await store.change({ type: 'edit-prompt', id: 'p', enabled: false });
    await store.last;
    store.choose({ prompt: 'p' });
    expect(store.choices.prompt).toBe('p');
    expect(texts().sort()).toEqual(['gardens', 'music', 'robots']);
    expect(store.choices.prompt).toBe(null);

    const { undo } = await store.command(MESSAGE.REMOVE_POSTS, { rows: [1] });
    await store.last;
    expect(texts().sort()).toEqual(['gardens', 'music']);
    expect([...store.positions]).toEqual(expect.arrayContaining([[3, 0], [2, 1]]));
    await store.command(MESSAGE.UNDO, { undo });
    await store.last;
    expect(texts().sort()).toEqual(['gardens', 'music', 'robots']);
    await store.change({ type: 'edit-prompt', id: 'p', enabled: true });
    await store.last;
    expect(texts()).toEqual(['robots']);

    await store.command(MESSAGE.ERASE_EVERYTHING);
    await store.last;
    expect(store.posts).toEqual([]);
    expect(store.view.all).toBe(0);
  });

  it('tells the person why something did not work', async () => {
    const { store } = await startBoth();
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: '  ' } });
    expect(store.notices.map(({ text }) => text)).toEqual(['Write what you are looking for.']);
    store.dismiss(store.notices[0].id);
    expect(store.notices).toEqual([]);
  });
});
