/** The panel and the worker talking to each other: whatever happens, the panel shows what is stored. */
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE, transact } from '../lib/collection/database.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { MESSAGE } from '../lib/messages.js';
import { Store } from '../panel/store.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://x.com/home');
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const readExtensionFile = async (/** @type {string} */ path) => new Response(await readFile(path));

/**
 * A worker and a panel that talk to each other as in the browser.
 * @param {{ fake?: ReturnType<typeof createFakeBrowser>, engine?: { load: any }, openFile?: (path: string) => Promise<Response>, panelFirst?: boolean }} [options]
 */
async function startBoth({ fake = createFakeBrowser(), engine = createFakeEngine(), openFile = readExtensionFile, panelFirst = false } = {}) {
  const { browser } = fake;
  const app = createApp({ browser, loadEngine: engine.load, LanguageModel: undefined });
  /** @type {any[]} */
  let listeners = [];
  const panelBrowser = /** @type {any} */ ({ ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (/** @type {any} */ listener) => listeners.push(listener) }, sendMessage: (/** @type {any} */ message) => send(app, message) } });
  browser.runtime.sendMessage = async (/** @type {any} */ message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const store = new Store({ browser: panelBrowser, openFile });
  /** @type {{ state: string, knowsWorker: boolean }[]} what there was to show each time the screen was drawn */
  const drawn = [];
  store.subscribe(() => drawn.push({ state: store.state, knowsWorker: store.status !== undefined }));
  if (panelFirst) {
    const opening = store.open();
    await vi.waitFor(() => expect(store.state).toBe('open'));
    await app.start();
    await opening;
  } else {
    await app.start();
    await store.open();
  }
  const offer = async (/** @type {string[]} */ ...texts) => {
    await send(app, { type: MESSAGE.POSTS, posts: texts.map((text) => ({ key: `x:${text}`, url: '', author: `Author of ${text}`, authorUrl: '', text, ad: false, image: '' })) }, FEED);
    await store.last;
  };
  /** A panel that is opened now, and closed again. */
  const openAnother = async () => {
    const following = listeners;
    listeners = [...following];
    const other = new Store({ browser: panelBrowser, openFile });
    await other.open();
    listeners = following;
    return other;
  };
  const texts = () => store.view.list.map((i) => store.posts[i].text);
  return { fake, app, store, drawn, offer, texts, openAnother, hear: (/** @type {any} */ message, /** @type {any} */ sender) => listeners.forEach((listener) => listener(message, sender)) };
}

/** Everything a panel shows, by row. @param {Store} store */
function shown(store) {
  const rows = (/** @type {number[]} */ positions) => positions.map((i) => store.posts[i].row);
  const { list, possible, earlier, prompts, ...counts } = store.view;
  return { list: rows(list), possible: rows(possible), earlier: rows(earlier), prompts: [...prompts], ...counts, posts: Object.fromEntries(store.posts.map((post) => [post.row, post])), settings: store.settings };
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
    await store.command(MESSAGE.UNDO, { undo });
    await store.last;
    expect(texts().sort()).toEqual(['gardens', 'music', 'robots']);

    await store.command(MESSAGE.ERASE_EVERYTHING);
    await store.last;
    expect(store.posts).toEqual([]);
    expect(store.view.all).toBe(0);
  });

  it('and always shows what a panel shows that is opened now', async () => {
    const { store, offer, openAnother } = await startBoth();
    const saved = { key: 'x:9', site: 'x.com', text: 'music in winter', at: 5, favourite: true };
    let undo = 0;
    /** @type {(() => Promise<unknown>)[]} */
    const steps = [
      () => store.change({ type: 'set', name: 'hasStarted', value: true }),
      () => offer('robots', 'gardens', 'music', 'nearly robots', 'nearly gardens'),
      () => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }),
      () => store.change({ type: 'set', name: 'rememberSkipped', value: true }),
      () => offer('nearly robots again', 'trains', 'robots at work'),
      () => store.change({ type: 'add-prompt', prompt: { id: 'q', text: 'trains', collects: false } }),
      async () => {
        ({ undo } = await store.command(MESSAGE.REMOVE_POSTS, { rows: [1, 5] }));
      },
      async () => expect(await store.command(MESSAGE.UNDO, { undo })).toEqual({ ok: true }),
      () => store.command(MESSAGE.SET_FAVOURITE, { rows: [2], favourite: true }),
      () => store.command(MESSAGE.SET_KEPT, { rows: [4], kept: true }),
      () => store.command(MESSAGE.SET_TOPIC, { rows: [3], topic: 't2' }),
      () => store.change({ type: 'ignore', list: 'words', value: 'work' }),
      () => store.change({ type: 'set', name: 'strictness', value: 'more' }),
      () => store.change({ type: 'edit-prompt', id: 'p', text: 'gardens' }),
      () => store.command(MESSAGE.RESTORE_POSTS, { posts: [saved] }),
      () => store.change({ type: 'move-prompt', id: 'q', to: 0 }),
      () => store.change({ type: 'set', name: 'rememberSkipped', value: false }),
      () => store.change({ type: 'remove-prompt', id: 'p' }),
      () => store.command(MESSAGE.ERASE_EVERYTHING),
      () => offer('robots', 'gardens')
    ];
    for (const [number, step] of steps.entries()) {
      await step();
      await vi.waitFor(async () => expect(shown(store), `step ${number + 1}`).toEqual(shown(await openAnother())));
    }
    expect(shown(store).list).toHaveLength(2);
  });

  it('also when it was opened before the worker was ready, after an update with another model', async () => {
    const older = createFakeEngine();
    /** The older model took one for the other. */
    const swapped = (/** @type {string} */ text) => (text === 'robots' ? 'gardens' : text === 'gardens' ? 'robots' : text);
    const load = async () => {
      const { readPost, readPrompt } = await older.load();
      return { readPost: (/** @type {string} */ text) => readPost(swapped(text)), readPrompt: (/** @type {string} */ text) => readPrompt(swapped(text)) };
    };
    const first = await startBoth({ engine: { load } });
    await first.store.change({ type: 'set', name: 'hasStarted', value: true });
    await first.offer('robots', 'gardens');
    await first.store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } });
    await transact(first.app.database, ['notes'], 'readwrite', (transaction) => {
      transaction.objectStore('notes').put('the older model', NOTE.MODEL);
    });

    const { store, texts, openAnother } = await startBoth({ fake: first.fake, panelFirst: true });
    await vi.waitFor(async () => {
      expect(store.posts.map(({ isRead }) => isRead)).toEqual([true, true]);
      expect(texts()).toEqual(['robots']);
      expect(shown(store)).toEqual(shown(await openAnother()));
    });
  });

  it('and nobody else', async () => {
    const { store, hear } = await startBoth();
    const status = /** @type {any} */ (store.status);
    const lie = { type: MESSAGE.STATUS, status: { ...status, unread: 7 } };
    hear(lie, { id: 'scrollcollector', url: 'https://x.com/home', tab: { id: 7 } });
    hear(lie, { id: 'somebody-else' });
    expect(store.status).toEqual(status);
    hear(lie, { id: 'scrollcollector' });
    expect(store.status?.unread).toBe(7);
  });

  it('and lists what the person asks for', async () => {
    const { store, offer, texts } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens', 'robots and gardens');
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots', collects: false } });
    await store.last;
    store.choose({ prompt: 'p' });
    expect(texts()).toEqual(['robots', 'robots and gardens']);
    store.choose({ words: 'gardens' });
    expect(texts()).toEqual(['robots and gardens']);
    store.choose({ prompt: null });
    expect(texts()).toEqual(['robots and gardens', 'gardens']);
    expect(store.notices).toEqual([]);
  });

  it('and forgets a post that is gone, wherever it stood, but no other', async () => {
    const { store, offer, texts, hear } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens', 'music', 'trains');
    for (const rows of [[4], [2]]) await store.command(MESSAGE.REMOVE_POSTS, { rows });
    hear({ type: MESSAGE.CHANGED, rows: [99], removed: [98] }, { id: 'scrollcollector' }); // stored and removed at once
    await store.last;
    expect(texts().sort()).toEqual(['music', 'robots']);
  });

  it('and takes a post the model has not read for no match, whatever stood at its place before', async () => {
    const { app, store, offer } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots');
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots', collects: false } });
    await store.command(MESSAGE.REMOVE_POSTS, { rows: [1] });
    vi.spyOn(app.model, 'readPost').mockRejectedValue(new Error('no model'));
    await offer('gardens');
    expect(store.view.list).toHaveLength(1);
    store.choose({ prompt: 'p' });
    expect(store.view).toMatchObject({ list: [], possible: [] });
  });

  it('and draws the screen as soon as the posts are read, when the worker answers, and after every change', async () => {
    const { store, drawn, offer, hear } = await startBoth({ panelFirst: true });
    expect([drawn[0], drawn.at(-1)]).toEqual([{ state: 'open', knowsWorker: false }, { state: 'open', knowsWorker: true }]);
    /** @type {(() => unknown)[]} */
    const steps = [
      () => store.change({ type: 'set', name: 'hasStarted', value: true }),
      () => offer('robots'),
      () => hear({ type: MESSAGE.STATUS, status: store.status }, { id: 'scrollcollector' }),
      () => store.choose({ words: 'gardens' }),
      () => store.notify('Saved.'),
      () => store.dismiss(store.notices[0].id)
    ];
    for (const [number, step] of steps.entries()) {
      drawn.length = 0;
      await step();
      await store.last;
      expect(drawn, `step ${number + 1}`).not.toEqual([]);
    }
  });
});

describe('a large collection', () => {
  /** @param {readonly { text: string }[]} posts @returns {() => number} how often somebody has looked at their words since */
  function countLooks(posts) {
    let looks = 0;
    for (const post of posts) {
      const { text } = post;
      Object.defineProperty(post, 'text', { get: () => looks++ >= 0 && text });
    }
    return () => looks;
  }

  it('is not read or searched for ignored words again when one post is added or another setting changes', async () => {
    const { store, offer, texts } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens and crypto');
    await store.change({ type: 'ignore', list: 'words', value: 'crypto' });
    await store.last;
    expect(texts()).toEqual(['robots']);
    const before = [...store.posts];
    const looks = countLooks(before);
    await offer('music');
    await store.change({ type: 'set', name: 'theme', value: 'dark' });
    await store.last;
    expect(store.view.list).toHaveLength(2);
    expect(before.every((post, i) => post === store.posts[i])).toBe(true);
    expect(looks()).toBe(0);
    await store.change({ type: 'stop-ignoring', list: 'words', value: 'crypto' });
    await store.last;
    expect(texts()).toHaveLength(3);
  });

  it('is compared only with a prompt that is new, not when posts arrive or something else changes', async () => {
    const { store, offer, texts } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens', 'music');
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } });
    const comparing = vi.spyOn(/** @type {VectorTable} */ (store.table), 'products'); // the worker compares as well, in a table of its own
    /** How often every post is compared with something. @param {() => Promise<unknown>} step */
    const comparisons = async (step) => {
      expect(store.view.list).not.toEqual([]);
      comparing.mockClear();
      await step();
      expect(store.view.list).not.toEqual([]);
      return comparing.mock.calls.length;
    };
    expect(await comparisons(() => store.change({ type: 'add-prompt', prompt: { id: 'q', text: 'gardens' } }))).toBe(1);
    expect(texts().sort()).toEqual(['gardens', 'robots']);
    expect(await comparisons(() => store.change({ type: 'edit-prompt', id: 'q', name: 'Gardens' }))).toBe(0);
    expect(await comparisons(() => store.change({ type: 'edit-prompt', id: 'p', collects: false }))).toBe(0);
    expect(texts()).toEqual(['gardens']);
    expect(await comparisons(() => store.change({ type: 'set', name: 'strictness', value: 'more' }))).toBe(0);
    expect(await comparisons(() => store.change({ type: 'set', name: 'strictness', value: 'balanced' }))).toBe(0);
    expect(await comparisons(() => offer('gardens in spring'))).toBe(0);
    expect(texts()).toEqual(['gardens in spring', 'gardens']);
  });

  it('is shown by a change before the change is reported as done', async () => {
    const { store, offer, texts } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens');
    expect(await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } })).toMatchObject({ ok: true });
    expect(texts()).toEqual(['robots']);
    expect(await store.change({ type: 'add-prompt', prompt: { id: 'q', text: 'robots' } })).toMatchObject({ ok: false });
  });

  it('is prepared for a search once, not at every key', async () => {
    const { store, offer } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots', 'gardens');
    store.choose({ words: 'r' });
    const { study, view } = store;
    expect(view.list).toHaveLength(2);
    const looks = countLooks(store.posts);
    store.choose({ words: 'ro' });
    expect(store.view.list).toHaveLength(1);
    expect(store.study).toBe(study);
    expect(looks()).toBe(0);
  });
});

describe('a message', () => {
  /** @type {Store} */
  let store;
  const texts = () => store.notices.map(({ text }) => text);
  const undo = { label: 'Undo', run: () => {} };
  beforeEach(() => {
    vi.useFakeTimers();
    store = new Store({ browser: createFakeBrowser().browser });
  });

  it('goes away by itself, or makes room for two newer ones', () => {
    store.notify('first');
    vi.advanceTimersByTime(5000);
    store.notify('second');
    expect(texts()).toEqual(['first', 'second']);
    vi.advanceTimersByTime(1000);
    expect(texts()).toEqual(['second']);
    store.notify('third');
    store.notify('fourth');
    expect(texts()).toEqual(['third', 'fourth']);
    vi.advanceTimersByTime(6000);
    expect(texts()).toEqual([]);
  });

  it('that offers something lasts as long as it promises, however many follow', () => {
    for (const text of ['Removed one.', 'Removed two.', 'Removed three.', 'Removed four.']) {
      store.notify(text, undo, 10);
      vi.advanceTimersByTime(1000);
    }
    for (const text of ['Saved.', 'Link copied.', 'Kept.']) store.notify(text);
    expect(texts()).toEqual(['Removed one.', 'Removed two.', 'Removed three.', 'Removed four.', 'Link copied.', 'Kept.']);
    vi.advanceTimersByTime(5999);
    expect(texts()).toEqual(['Removed one.', 'Removed two.', 'Removed three.', 'Removed four.', 'Link copied.', 'Kept.']);
    vi.advanceTimersByTime(1);
    expect(texts()).toEqual(['Removed two.', 'Removed three.', 'Removed four.']);
    vi.advanceTimersByTime(3000);
    expect(texts()).toEqual([]);
  });

  it('about a long piece of work can stay until the work is done', () => {
    const working = store.notify('Your posts are being brought over.', undefined, Infinity);
    for (const text of ['first', 'second', 'third']) store.notify(text);
    vi.advanceTimersByTime(3_600_000);
    expect(texts()).toEqual(['Your posts are being brought over.']);
    const saved = store.notify('Saved.');
    store.dismiss(working);
    expect(texts()).toEqual(['Saved.']);
    store.dismiss(saved);
    expect(texts()).toEqual([]);
  });
});

describe('when something does not work', () => {
  it('the person reads why', async () => {
    const { store } = await startBoth();
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: '  ' } });
    expect(store.notices.map(({ text }) => text)).toEqual(['Write what you are looking for.']);
    store.dismiss(store.notices[0].id);
    expect(store.notices).toEqual([]);
  });

  it('and still reads it when posts arrive afterwards', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, offer } = await startBoth({ openFile: () => Promise.reject(new Error('A file of the extension is missing.')) });
    expect(store.state).toBe('failed');
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots');
    expect(store.state).toBe('failed');
  });

  it('and reads it at once when it happens while the panel is open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, drawn, offer } = await startBoth();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await store.last;
    store.database?.close();
    await offer('robots');
    expect(drawn.at(-1)?.state, 'it can be opened again').toBe('open');
    expect(store.posts).toHaveLength(1);

    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('The disk is gone.');
    });
    store.database?.close();
    await offer('robots in the garden');
    expect(drawn.at(-1)?.state).toBe('failed');
  });

  it.each([
    ['gives no answer', async () => undefined, 'The extension did not answer. Please try again.'],
    ['was updated while the panel was open', () => Promise.reject(new Error('Extension context invalidated.')), 'The extension was updated or restarted. Close this panel and open it again.']
  ])('the person reads what to do when the extension %s', async (_, sendMessage, text) => {
    const { browser } = createFakeBrowser();
    const store = new Store({ browser: { ...browser, runtime: { ...browser.runtime, sendMessage } } });
    expect(await store.command(MESSAGE.REMOVE_POSTS, { rows: [1] })).toMatchObject({ ok: false, error: text });
    expect(store.notices).toMatchObject([{ text }]);
  });

  it('the posts stay listed while a prompt has not been read by the model', async () => {
    const engine = createFakeEngine();
    engine.fails = true;
    const { store, offer, texts } = await startBoth({ engine });
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    await offer('robots');
    await store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'gardens' } });
    await store.last;
    expect([store.state, texts()]).toEqual(['open', ['robots']]);
  });
});
