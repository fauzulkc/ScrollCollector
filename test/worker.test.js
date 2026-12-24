/** The service worker as a whole: what becomes of posts and commands, also when several things happen at once. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAllPosts, readNote, NOTE } from '../lib/collection/database.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MAXIMUM_POSTS, MESSAGE, POST_STATUS, UNDO_SECONDS } from '../lib/messages.js';
import { choicesIn } from '../lib/settings/settings.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://www.linkedin.com/feed/');
let number = 0;
const post = (text, more = {}) => ({ key: `li:urn:li:activity:${7000 + ++number}`, url: `https://www.linkedin.com/feed/update/urn:li:activity:${7000 + number}/`, author: 'Ada', authorUrl: '', text, ad: false, image: '', ...more });

/** @param {number} milliseconds */
const pause = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });
/**
 * A model that has failed is started again at once, unless the test brings its own `pause`.
 * @param {ReturnType<typeof createFakeBrowser>} [fake] @param {ReturnType<typeof createFakeEngine>} [engine] @param {object} [environment]
 */
async function start(fake = createFakeBrowser(), engine = createFakeEngine(), environment = {}) {
  const app = createApp({ browser: fake.browser, loadEngine: engine.load, LanguageModel: undefined, pause: async (milliseconds) => (engine.fails ? undefined : pause(milliseconds)), ...environment });
  await app.start();
  return { ...fake, app, engine, posts: () => readAllPosts(app.database) };
}
/** Makes a function wait before it does its work. @param {any} owner @param {string} name @param {(...input: any[]) => boolean} [which] @returns {() => void} lets it go on */
function hold(owner, name, which = () => true) {
  const { promise, resolve } = Promise.withResolvers();
  const work = owner[name].bind(owner);
  owner[name] = async (/** @type {any[]} */ ...input) => {
    if (which(...input)) await promise;
    return work(...input);
  };
  return () => resolve(undefined);
}
const change = (app, value) => send(app, { type: MESSAGE.CHANGE_SETTINGS, change: value });
const addPrompt = (app, text, more = {}) => change(app, { type: 'add-prompt', prompt: { id: text, text, ...more } });
const offer = (app, ...posts) => send(app, { type: MESSAGE.POSTS, posts }, FEED).then((answer) => answer.results);
const begin = (app) => change(app, { type: 'set', name: 'hasStarted', value: true });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a start', () => {
  it('closes settings and keys to the scripts in web pages', async () => {
    const fake = createFakeBrowser();
    const close = vi.spyOn(fake.browser.storage.local, 'setAccessLevel');
    await start(fake);
    expect(close).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  });

  it('does not load the model while there is nothing to read, and loads it once for everything that comes', async () => {
    const engine = createFakeEngine();
    const load = vi.spyOn(engine, 'load');
    const { app } = await start(createFakeBrowser(), engine);
    await begin(app);
    await send(app, { type: MESSAGE.GET_STATUS });
    expect(load).not.toHaveBeenCalled();
    await Promise.all([offer(app, post('robots')), offer(app, post('gardens')), addPrompt(app, 'music')]);
    expect(load).toHaveBeenCalledOnce();
  });

  it('says that it brings over the posts of the last version, and does so once', async () => {
    const fake = createFakeBrowser();
    const upgradesOfStart = async () => {
      const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
      const report = vi.spyOn(app.status, 'set');
      await app.start();
      return report.mock.calls.flatMap(([{ upgrade = [] }]) => upgrade).map(({ state }) => state);
    };
    expect(await upgradesOfStart()).toEqual(['running', 'none']);
    expect(await upgradesOfStart()).toEqual([]);
  });

  it('that brings over older posts says so to a panel that is opened meanwhile', async () => {
    const fake = createFakeBrowser({ stored: { stack: [{ textSnippet: 'robots at work', sourcePlatform: 'LinkedIn', timestamp: 5 }] } });
    const goOn = hold(fake.browser.storage.local, 'get', (names) => Array.isArray(names) && names.includes('stack'));
    const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    const opening = app.start();
    expect((await send(app, { type: MESSAGE.GET_STATUS })).status.upgrade).toEqual({ state: 'running', error: '' });
    goOn();
    await opening;
    expect((await send(app, { type: MESSAGE.GET_STATUS })).status.upgrade).toEqual({ state: 'done', error: '' });
  });

  it('that cannot bring over the posts of the last version says so, and does nothing else until one can', async () => {
    const error = 'Your posts from the last version could not be brought over: The disk is full.';
    const fake = createFakeBrowser({ stored: { settings: { hasStarted: true } } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { put } = IDBObjectStore.prototype;
    const storing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (value, name) {
      if (name === NOTE.IMPORTED) throw new Error('The disk is full.');
      return put.call(this, value, name);
    });
    const { app } = await start(fake);
    expect((await send(app, { type: MESSAGE.GET_STATUS })).status.upgrade).toEqual({ state: 'failed', error });
    expect(await addPrompt(app, 'robots')).toEqual({ ok: false, error });
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.IGNORED]);

    storing.mockRestore();
    const next = await start(fake);
    expect(await addPrompt(next.app, 'robots')).toMatchObject({ ok: true });
    expect(await offer(next.app, post('robots'))).toEqual([POST_STATUS.COLLECTED]);
  });

  it('that cannot open the collection says so, and is tried again when somebody needs it a little later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['Date'] });
    const opening = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('Internal error opening backing store.', 'UnknownError');
    });
    const { browser } = createFakeBrowser({ stored: { settings: { hasStarted: true } } });
    const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    await expect(app.start()).rejects.toThrow('Internal error');
    const upgrade = async () => (await send(app, { type: MESSAGE.GET_STATUS })).status.upgrade;
    expect(await upgrade()).toEqual({ state: 'failed', error: 'Your collection could not be opened, perhaps because this computer has no free space left.' });

    opening.mockRestore();
    expect(await offer(app, post('robots')), 'at once').toBe(undefined);
    vi.advanceTimersByTime(5000);
    expect(await Promise.all([offer(app, post('robots')), offer(app, post('gardens'))])).toEqual([[POST_STATUS.COLLECTED], [POST_STATUS.COLLECTED]]);
    expect(await upgrade()).toEqual({ state: 'none', error: '' });
  });

  it('that is still bringing over older posts can be told to erase everything: nothing is left, and nothing comes back', async () => {
    const older = { textSnippet: 'robots at work', sourcePlatform: 'LinkedIn', postKey: 'li:urn:li:activity:7001', sourceUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:7001/', timestamp: 5 };
    const fake = createFakeBrowser({ stored: { stack: [older] } });
    const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    void app.start();
    expect(await send(app, { type: MESSAGE.ERASE_EVERYTHING })).toEqual({ ok: true });
    expect(await readAllPosts(app.database)).toEqual([]);
    expect(await (await start(fake)).posts()).toEqual([]);
  });

  it('has an open panel read its posts again only when posts are waiting for the model', async () => {
    const fake = createFakeBrowser();
    const { app } = await start(fake);
    const heard = () => fake.told.splice(0).filter(({ type }) => type === MESSAGE.CHANGED);
    expect(heard()).toEqual([{ type: MESSAGE.CHANGED, everything: true }]);
    await app.collector.readUnread();
    await start(fake);
    expect(heard()).toEqual([]);
  });

  it('knows which keys are stored, and tells the panel no more of them than the end', async () => {
    const { app } = await start(createFakeBrowser({ stored: { secrets: { openai: 'invented-for-this-test-WXYZ' } } }));
    expect((await send(app, { type: MESSAGE.GET_STATUS })).status.keys).toEqual({ openai: { set: true, ending: 'WXYZ' }, jev: { set: false, ending: '' } });
  });

  it('sends the panel several changes of its state together', async () => {
    const { app, told } = await start();
    await app.collector.readUnread(); // what the start does; it changes the state as well
    const states = () => told.filter(({ type, status }) => type === MESSAGE.STATUS && status.unread > 0);
    for (const unread of [3, 2, 1]) app.status.set({ unread });
    await vi.waitFor(() => expect(states()).not.toEqual([]));
    expect(states().map(({ status }) => status.unread)).toEqual([1]);
  });

  it('goes on when nobody listens: the panel is closed, and a page has no reader', async () => {
    const nobodyListens = () => Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
    const fake = createFakeBrowser({ tabs: [{ id: 4, url: 'https://www.linkedin.com/feed/' }] });
    Object.assign(fake.browser.runtime, { sendMessage: nobodyListens });
    Object.assign(fake.browser.tabs, { sendMessage: nobodyListens });
    const { app } = await start(fake);
    await begin(app);
    await addPrompt(app, 'robots');
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.COLLECTED]);
  });
});

describe('before the person said yes', () => {
  it('reads nothing', async () => {
    const { app, posts } = await start();
    expect(await send(app, { type: MESSAGE.PAGE_READY }, FEED)).toEqual({ ok: true, enabled: false });
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.IGNORED]);
    expect(await posts()).toEqual([]);
  });
});

describe('collecting', () => {
  it('keeps everything while no prompt collects', async () => {
    const { app, posts, told } = await start();
    await begin(app);
    expect((await send(app, { type: MESSAGE.PAGE_READY }, FEED)).enabled).toBe(true);
    expect(await offer(app, post('robots'), post('nothing special'))).toEqual([POST_STATUS.COLLECTED, POST_STATUS.COLLECTED]);
    expect((await posts()).map(({ text, collected, site }) => [text, collected, site])).toEqual([['robots', true, 'linkedin.com'], ['nothing special', true, 'linkedin.com']]);
    expect(told.filter(({ type }) => type === MESSAGE.CHANGED).at(-1)).toEqual({ type: MESSAGE.CHANGED, rows: [1, 2] });
  });

  it('keeps matches and possible matches of a prompt, and skips the rest', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    expect(await offer(app, post('robots at work'), post('nearly robots'), post('gardens'))).toEqual([POST_STATUS.COLLECTED, POST_STATUS.POSSIBLE, POST_STATUS.SKIPPED]);
    expect((await posts()).map(({ text, collected }) => [text, collected])).toEqual([['robots at work', true], ['nearly robots', false]]);
  });

  it('is not decided by a prompt that is switched off or only sorts', async () => {
    const { app } = await start();
    await begin(app);
    await addPrompt(app, 'robots', { collects: false });
    expect(await offer(app, post('gardens'))).toEqual([POST_STATUS.COLLECTED]);
    await change(app, { type: 'edit-prompt', id: 'robots', collects: true });
    expect(await offer(app, post('gardens again'))).toEqual([POST_STATUS.SKIPPED]);
    await addPrompt(app, 'gardens', { collects: false });
    expect(await offer(app, post('gardens and nothing else'))).toEqual([POST_STATUS.SKIPPED]);
    await change(app, { type: 'edit-prompt', id: 'robots', enabled: false });
    expect(await offer(app, post('gardens once more'))).toEqual([POST_STATUS.COLLECTED]);
  });

  it('is never sure about a language the model does not know', async () => {
    const { app } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    expect(await offer(app, post('foreign robots'))).toEqual([POST_STATUS.POSSIBLE]);
  });

  it('remembers skipped posts only when asked to', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await change(app, { type: 'set', name: 'rememberSkipped', value: true });
    expect(await offer(app, post('gardens in spring'))).toEqual([POST_STATUS.SKIPPED]);
    expect((await posts()).map(({ collected }) => collected)).toEqual([false]);
    await addPrompt(app, 'gardens');
    await app.tidy.run();
    expect((await posts()).map(({ collected }) => collected)).toEqual([true]);
  });

  it('stores a post once and completes it with a longer text', async () => {
    const { app, posts, engine } = await start();
    await begin(app);
    const first = post('robots are …', { author: '' });
    await offer(app, first);
    const reads = engine.reads.length;
    expect(await offer(app, { ...first })).toEqual([POST_STATUS.COLLECTED]);
    expect(engine.reads.length).toBe(reads);
    await offer(app, { ...first, text: 'robots are everywhere now, and this is the whole story', author: 'Ada' });
    expect((await posts()).map(({ text, author }) => [text, author])).toEqual([['robots are everywhere now, and this is the whole story', 'Ada']]);
  });

  it('reads what an author has corrected, and compares that with the prompts', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const first = post('robots at the fair on Saturday');
    expect(await offer(app, first)).toEqual([POST_STATUS.COLLECTED]);
    await addPrompt(app, 'gardens');
    await offer(app, { ...first, text: 'gardens at the fair on Sunday' });
    const [stored] = await posts();
    expect(stored.text).toBe('gardens at the fair on Sunday');
    expect(Array.from(stored.vector)).toEqual(Array.from((await createFakeEngine().load()).readPost(stored.text).vector));
  });

  it('finds a post again under a better key, but keeps two posts with the same words apart', async () => {
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots', { key: 't:abc', url: '' }));
    const strong = post('robots');
    await offer(app, strong);
    expect((await posts()).map(({ key, url }) => [key, url])).toEqual([[strong.key, strong.url.replace(/\/$/, '')]]);
    await offer(app, post('robots'));
    expect(await posts()).toHaveLength(2);
  });

  it('ignores ads, ignored authors, words and sites', async () => {
    const { app, posts } = await start();
    await begin(app);
    await change(app, { type: 'ignore', list: 'authors', value: 'Bob' });
    await change(app, { type: 'ignore', list: 'words', value: 'crypto' });
    expect(await offer(app, post('robots', { ad: true }), post('trains', { author: 'BOB' }), post('music and crypto'), post('cooking'))).toEqual([POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.COLLECTED]);
    await change(app, { type: 'set-site', host: 'linkedin.com', enabled: false });
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.IGNORED]);
    expect(await posts()).toHaveLength(1);
  });

  it('takes promoted posts when the person wants them', async () => {
    const { app, posts } = await start();
    await begin(app);
    await change(app, { type: 'set', name: 'collectAds', value: true });
    expect(await offer(app, post('robots', { ad: true }))).toEqual([POST_STATUS.COLLECTED]);
    expect(await posts()).toMatchObject([{ ad: true }]);
  });

  it('asks the page to come back when the model fails, stores nothing, and starts the model again a little later', async () => {
    const { promise: aLittleLater, resolve: itIsLater } = Promise.withResolvers();
    const engine = createFakeEngine();
    const load = vi.spyOn(engine, 'load');
    const { app, posts } = await start(createFakeBrowser(), engine, { pause: (milliseconds) => (milliseconds === 5000 ? aLittleLater : pause(milliseconds)) });
    await begin(app);
    engine.fails = true;
    await addPrompt(app, 'robots');
    const seen = [post('robots 1'), post('robots 2'), post('robots 3')];
    expect(await offer(app, ...seen)).toEqual(seen.map(() => POST_STATUS.RETRY));
    expect(await posts()).toEqual([]);
    expect(app.status.current.model).toEqual({ state: 'failed', error: 'The model could not be started: no model.' });
    expect(load, 'for a prompt and three posts').toHaveBeenCalledOnce();
    engine.fails = false;
    expect(await offer(app, ...seen)).toEqual(seen.map(() => POST_STATUS.RETRY));
    itIsLater(undefined);
    expect(await offer(app, ...seen)).toEqual(seen.map(() => POST_STATUS.COLLECTED));
    expect(app.status.current.model).toEqual({ state: 'ready', error: '' });
  });

  it('asks the page to come back when the prompts are known from the last start, but the model fails now', async () => {
    const fake = createFakeBrowser();
    const { app } = await start(fake);
    await begin(app);
    await addPrompt(app, 'robots');
    const next = await start(fake, Object.assign(createFakeEngine(), { fails: true }));
    expect(await offer(next.app, post('robots'))).toEqual([POST_STATUS.RETRY]);
    expect(await next.posts()).toEqual([]);
  });

  it('keeps posts for later when everything is collected and the model fails', async () => {
    const { app, posts, engine } = await start();
    await begin(app);
    engine.fails = true;
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.COLLECTED]);
    expect((await posts())[0].vector).toBe(null);
    engine.fails = false;
    await app.collector.readUnread();
    expect((await posts())[0].vector).toBeInstanceOf(Int8Array);
    expect(await readNote(app.database, NOTE.UNREAD)).toBe(undefined);
  });

  it('asks the page to come back when a post could not be stored, and says so until one could', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, posts } = await start();
    await begin(app);
    vi.spyOn(app.collection, 'save').mockRejectedValueOnce(new Error('The disk is full.'));
    const seen = post('robots');
    expect(await offer(app, seen)).toEqual([POST_STATUS.RETRY]);
    expect(app.status.current.storeError).toBe('The last posts could not be stored, perhaps because this computer has no free space left.');
    expect(await offer(app, seen)).toEqual([POST_STATUS.COLLECTED]);
    expect(app.status.current.storeError).toBe('');
    expect(await posts()).toHaveLength(1);

    app.status.noteStoring(false);
    expect(await send(app, { type: MESSAGE.RESTORE_POSTS, posts: [{ ...post('gardens'), site: 'x.com', at: 5 }] })).toEqual({ ok: true, added: 1 });
    expect(app.status.current.storeError).toBe('');
  });

  it('gets the picture of a post that can be shown, from an https address only', async () => {
    const { app } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await change(app, { type: 'set', name: 'rememberSkipped', value: true });
    const get = vi.spyOn(app.previews, 'add').mockImplementation(() => {});
    const image = 'https://example.com/picture.webp';
    await offer(app, post('robots', { image }), post('nearly robots', { image }), post('gardens', { image }), post('robots', { image: 'http://example.com/' }), post('robots', { image: 'data:image/png,' }), post('robots', { image: 7 }));
    expect(get.mock.calls).toEqual([[1, image], [2, image]]);
  });

  it('refuses malformed posts', async () => {
    const { app, posts } = await start();
    await begin(app);
    expect(await offer(app, null, { key: 7, text: 'robots' }, { key: 'x:1' }, { key: 'k'.repeat(4000), text: 'robots' }, post('music', { url: 'javascript:alert(1)', authorUrl: 'data:text/html,x' }))).toEqual([POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.COLLECTED]);
    expect((await posts()).map(({ url, authorUrl }) => [url, authorUrl])).toEqual([['', '']]);
  });
});

describe('commands of the panel', () => {
  it('removes posts, brings them back within ten seconds, and does not collect removed ones again', async () => {
    const { app, posts } = await start();
    await begin(app);
    const seen = post('robots');
    await offer(app, seen, post('gardens'));
    const { undo } = await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    expect(await posts()).toHaveLength(1);
    expect(await offer(app, seen)).toEqual([POST_STATUS.IGNORED]);
    expect(await send(app, { type: MESSAGE.UNDO, undo })).toEqual({ ok: true });
    expect((await posts()).map(({ row }) => row)).toEqual([1, 2]);
    expect(await send(app, { type: MESSAGE.UNDO, undo })).toEqual({ ok: false, error: 'It is too late to undo this.' });
  });

  it('takes something back at the second click when the disk refused the first', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    const { undo } = await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('This is full.', 'QuotaExceededError');
    });
    expect(await send(app, { type: MESSAGE.UNDO, undo })).toMatchObject({ ok: false });
    expect(await posts()).toEqual([]);
    expect(await Promise.all([1, 2].map(() => send(app, { type: MESSAGE.UNDO, undo })))).toMatchObject([{ ok: true }, { ok: false }]);
    expect(await posts()).toHaveLength(1);
  });

  it('says how many posts it has removed: some may be gone already', async () => {
    const { app } = await start();
    await begin(app);
    await offer(app, post('robots'), post('gardens'));
    expect(await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1, 2, 99] })).toMatchObject({ removed: 2 });
    expect(await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1, 2] })).toMatchObject({ removed: 0 });
  });

  it('takes back a mark with everything that came with it', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await offer(app, post('nearly robots'), post('robots'));
    const before = await posts();
    expect(before).toMatchObject([{ collected: false }, { collected: true }]);
    for (const mark of [{ type: MESSAGE.SET_FAVOURITE, favourite: true }, { type: MESSAGE.SET_KEPT, kept: true }, { type: MESSAGE.SET_TOPIC, topic: 't4' }]) {
      const { undo } = await send(app, { ...mark, rows: [1, 2] });
      expect(await posts()).not.toEqual(before);
      expect(await send(app, { type: MESSAGE.UNDO, undo })).toEqual({ ok: true });
      expect(await posts()).toEqual(before);
    }
  });

  it('cannot bring removed posts back when the panel no longer offers it', async () => {
    const { app } = await start();
    await begin(app);
    await offer(app, post('robots'), post('gardens'));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const first = await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    vi.advanceTimersByTime(UNDO_SECONDS * 1000);
    expect(await send(app, { type: MESSAGE.UNDO, undo: first.undo })).toEqual({ ok: true });
    const second = await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    vi.advanceTimersByTime(2 * UNDO_SECONDS * 1000);
    expect(await send(app, { type: MESSAGE.UNDO, undo: second.undo })).toMatchObject({ ok: false });
  });

  it('tells an open panel what to read again, and what is gone', async () => {
    const { app, told } = await start();
    await begin(app);
    await offer(app, post('robots'), post('gardens'));
    const heardAfter = async (/** @type {object} */ message) => {
      told.length = 0;
      expect(await send(app, message)).toMatchObject({ ok: true });
      return told.filter(({ type }) => type === MESSAGE.CHANGED).map(({ type, ...change }) => change);
    };
    const marks = [{ type: MESSAGE.SET_FAVOURITE, favourite: true }, { type: MESSAGE.SET_KEPT, kept: true }, { type: MESSAGE.SET_TOPIC, topic: 't4' }];
    for (const mark of marks) expect(await heardAfter({ ...mark, rows: [2, 99] })).toEqual([{ rows: [2] }]);
    const { undo } = await send(app, { type: MESSAGE.SET_KEPT, rows: [1, 2, 99], kept: true });
    expect(await heardAfter({ type: MESSAGE.UNDO, undo })).toEqual([{ rows: [1, 2] }]);
    expect(await heardAfter({ type: MESSAGE.REMOVE_POSTS, rows: [1, 2, 99] })).toEqual([{ removed: [1, 2] }]);
    expect(await heardAfter({ type: MESSAGE.ERASE_EVERYTHING })).toEqual([{ everything: true }]);
    expect(await heardAfter({ type: MESSAGE.CHANGE_SETTINGS, change: { type: 'set', name: 'paused', value: true } })).toEqual([{ settings: true }]);
  });

  it.each([['a favourite', MESSAGE.SET_FAVOURITE, 'favourite'], ['a post to keep', MESSAGE.SET_KEPT, 'kept']])('takes a possible match into the collection as %s, where it stays', async (_, type, mark) => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await offer(app, post('nearly robots'), post('nearly robots again'));
    await send(app, { type, rows: [1], [mark]: true });
    await send(app, { type, rows: [1, 2], [mark]: false });
    expect(await posts()).toMatchObject([{ collected: true, [mark]: false }, { collected: false, [mark]: false }]);
  });

  it('takes a possible match into the collection when the person chooses its topic, where it stays', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await offer(app, post('nearly robots'), post('nearly robots again'));
    await send(app, { type: MESSAGE.SET_TOPIC, rows: [1], topic: 't4' });
    await send(app, { type: MESSAGE.SET_TOPIC, rows: [1, 2], topic: null });
    expect(await posts()).toMatchObject([{ collected: true, topic: null }, { collected: false, topic: null }]);
  });

  it('marks posts', async () => {
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    await send(app, { type: MESSAGE.SET_FAVOURITE, rows: [1, 99], favourite: true });
    await send(app, { type: MESSAGE.SET_KEPT, rows: [1], kept: true });
    await send(app, { type: MESSAGE.SET_TOPIC, rows: [1], topic: 't4' });
    expect(await send(app, { type: MESSAGE.SET_TOPIC, rows: [1], topic: 'nonsense' })).toMatchObject({ ok: false });
    expect((await posts())[0]).toMatchObject({ favourite: true, kept: true, topic: 't4' });
  });

  it('explains a refused change and keeps the settings', async () => {
    const { app } = await start();
    await addPrompt(app, 'robots');
    expect(await change(app, { type: 'add-prompt', prompt: { id: 'two', text: ' ROBOTS ' } })).toEqual({ ok: false, error: 'You already have a prompt with these words.' });
    expect(app.settings.prompts).toHaveLength(1);
  });

  it('applies changes that arrive together one after the other', async () => {
    const { app, local } = await start();
    await Promise.all(['robots', 'gardens', 'music'].map((text) => addPrompt(app, text)));
    expect(local.get('settings').prompts.map(({ text }) => text)).toEqual(['robots', 'gardens', 'music']);
    expect(Object.keys(await readNote(app.database, NOTE.PROMPTS))).toHaveLength(3);
  });

  it('stores what the person has chosen, not what is only the default today', async () => {
    const { app, local } = await start();
    await begin(app);
    expect(local.get('settings')).toEqual(choicesIn(app.settings));
    expect(local.get('settings')).not.toHaveProperty('strictness');
  });

  it('erases everything but the settings', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await offer(app, post('robots'));
    app.status.set({ waiting: 1 }); // a post waits for its second opinion
    await send(app, { type: MESSAGE.ERASE_EVERYTHING });
    expect(await posts()).toEqual([]);
    expect(app.status.current.waiting).toBe(0);
    expect(app.settings.prompts).toHaveLength(1);
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.COLLECTED]);
  });

  it('erases the posts too that it is still reading', async () => {
    const { app, engine, posts } = await start();
    await begin(app);
    const seen = [1, 2, 3].map(() => offer(app, ...Array.from({ length: MAXIMUM_POSTS }, () => post('robots'))));
    await vi.waitFor(() => expect(engine.reads).not.toEqual([]), { interval: 1 });
    await send(app, { type: MESSAGE.ERASE_EVERYTHING });
    expect((await Promise.all(seen)).flat()).toEqual(Array(3 * MAXIMUM_POSTS).fill(POST_STATUS.IGNORED));
    expect(await posts()).toEqual([]);
  });

  it('reads no other post until it has done what somebody clicked, however many are waiting', async () => {
    const { app, engine, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    const seen = [1, 2, 3, 4, 5].map(() => offer(app, ...Array.from({ length: MAXIMUM_POSTS }, () => post('gardens'))));
    await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(1), { interval: 1 });
    const goOn = hold(app.collection, 'change');
    const click = send(app, { type: MESSAGE.SET_FAVOURITE, rows: [1], favourite: true });
    const before = engine.reads.length;
    await app.environment.pause(200); // enough for all of them
    expect(engine.reads.length - before).toBeLessThanOrEqual(1);
    goOn();
    await Promise.all([click, ...seen]);
    expect(await posts()).toHaveLength(1 + 5 * MAXIMUM_POSTS);
  });

  it('goes on reading while a click takes long to answer', async () => {
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    const goOn = hold(app.collection, 'change');
    const click = send(app, { type: MESSAGE.SET_FAVOURITE, rows: [1], favourite: true });
    expect(await offer(app, post('gardens'))).toEqual([POST_STATUS.COLLECTED]);
    goOn();
    await click;
    expect(await posts()).toMatchObject([{ favourite: true }, { favourite: false }]);
  });

  it('undoes nothing after everything was erased', async () => {
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    const { undo } = await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    await send(app, { type: MESSAGE.ERASE_EVERYTHING });
    expect(await send(app, { type: MESSAGE.UNDO, undo })).toEqual({ ok: false, error: 'It is too late to undo this.' });
    expect(await posts()).toEqual([]);
  });

  it('takes rows from the panel as they come: numbers it does not know, or nothing at all', async () => {
    const { app, posts } = await start();
    await begin(app);
    await offer(app, post('robots'));
    for (const rows of [undefined, null, 'all', [99], [-1, 0, 0.5, '1', null]]) {
      for (const type of [MESSAGE.SET_FAVOURITE, MESSAGE.SET_KEPT, MESSAGE.REMOVE_POSTS]) expect(await send(app, { type, rows })).toMatchObject({ ok: true });
    }
    expect(await posts()).toMatchObject([{ favourite: false, kept: false }]);
  });
});

describe('posts from a file the person exported', () => {
  const saved = { key: 'x:1', site: 'x.com', url: 'https://x.com/a/status/1', author: 'A', authorUrl: 'https://x.com/a', text: 'robots', at: 5, ad: false, favourite: true, kept: false, topic: 't2' };
  const restore = (/** @type {any} */ app, /** @type {any[]} */ ...posts) => send(app, { type: MESSAGE.RESTORE_POSTS, posts });

  it('come back as they were, once', async () => {
    const { app, posts } = await start();
    expect(await restore(app, saved, { ...saved, topic: null })).toEqual({ ok: true, added: 1 });
    expect(await restore(app, saved)).toEqual({ ok: true, added: 0 });
    expect(await posts()).toMatchObject([{ ...saved, collected: true }]);
    await vi.waitFor(async () => expect((await posts())[0].vector).toBeInstanceOf(Int8Array));
  });

  it('are shown at once, also when the model cannot read them', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { app, told } = await start(undefined, Object.assign(createFakeEngine(), { fails: true }));
    await restore(app, saved);
    expect(told).toContainEqual({ type: MESSAGE.CHANGED, rows: [1] });
    await vi.waitFor(() => expect(reported).toHaveBeenCalled());
  });

  it('give a post that is stored its marks back, and nothing else', async () => {
    const { app, posts } = await start();
    await begin(app);
    const seen = post('robots');
    await offer(app, seen);
    expect(await restore(app, { ...saved, key: seen.key, site: 'linkedin.com', author: 'Somebody else' })).toEqual({ ok: true, added: 0 });
    expect(await posts()).toMatchObject([{ at: 5, author: 'Ada', favourite: true, topic: 't2' }]);
  });

  it('come back although they were removed', async () => {
    const { app, posts } = await start();
    await restore(app, saved);
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    expect(await restore(app, saved)).toEqual({ ok: true, added: 1 });
    expect(await posts()).toHaveLength(1);
  });

  it('bring the second opinions about them along, as far as they can be some', async () => {
    const { app, posts } = await start();
    const opinion = { probability: 0.9, by: 'openai', at: 4 };
    const wrong = { 'Not a name': opinion, c: { ...opinion, probability: 1.1 }, d: { ...opinion, probability: '0.9' }, e: { ...opinion, by: 'me' }, f: null };
    await restore(app, { ...saved, answers: { abc123: opinion, b: { probability: 1, by: 'browser' }, ...wrong } });
    expect((await posts())[0].answers).toEqual({ abc123: opinion, b: { probability: 1, by: 'browser', at: 0 } });
  });

  it('are checked: a file can hold anything', async () => {
    const { app, posts } = await start();
    const tomorrow = Date.now() + 86_400_000;
    const damaged = [null, 7, 'x', [], {}, { ...saved, key: '' }, { ...saved, key: 7 }, { ...saved, site: '' }, { ...saved, site: 'not a site' }, { ...saved, text: '  ' }, { ...saved, text: ['robots'] }];
    expect(await restore(app, ...damaged)).toEqual({ ok: true, added: 0 });
    expect(await restore(app, { ...saved, url: 'javascript:alert(1)', authorUrl: 'data:text/html,x', at: tomorrow, topic: 'nonsense', favourite: 'yes', author: { name: 'A' }, answers: { x: 1 }, vector: [1], collected: 'no', row: 77 })).toEqual({ ok: true, added: 1 });
    const [post] = await posts();
    expect(post).toMatchObject({ row: 1, url: '', authorUrl: '', topic: null, favourite: false, author: '', answers: {}, collected: true });
    expect(post.at).toBeLessThan(tomorrow);
    for (const posts of [undefined, null, 'x', {}]) expect(await send(app, { type: MESSAGE.RESTORE_POSTS, posts })).toEqual({ ok: true, added: 0 });
  });

  it('that were only possible matches are no more than that, unless the person has marked them', async () => {
    const { app, posts } = await start();
    const possible = { ...saved, favourite: false, collected: false };
    await restore(app, possible, { ...possible, key: 'x:2', text: 'gardens', favourite: true }, { ...possible, key: 'x:3', text: 'music', kept: true }, { ...possible, key: 'x:4', text: 'trains', collected: undefined });
    expect((await posts()).map(({ collected }) => collected)).toEqual([false, true, true, true]);
    await begin(app);
    await offer(app, { ...post('robots'), key: 'x:1' });
    expect((await posts()).find(({ key }) => key === 'x:1')).toMatchObject({ collected: true });
  });

  it('are not gone at the next tidying, however old the possible matches among them are', async () => {
    const { app, posts } = await start();
    await begin(app);
    await restore(app, { ...saved, text: 'nearly robots', favourite: false, collected: false, at: 1_700_000_000_000 });
    await app.tidy.run();
    expect(await posts()).toMatchObject([{ collected: false, at: 1_700_000_000_000 }]);
  });

  it('have a date, however the file writes it', async () => {
    const { app, posts } = await start();
    const before = Date.now();
    const dates = [1_700_000_000_000, '1700000000000', '2023-11-14T22:13:20Z', 'some day', '', null, undefined, {}, -5, NaN];
    await restore(app, ...dates.map((at, i) => ({ ...saved, key: `x:${i}`, text: `robots ${i}`, at })));
    const stored = (await posts()).map(({ at }) => at);
    expect(stored.slice(0, 3)).toEqual([1_700_000_000_000, 1_700_000_000_000, 1_700_000_000_000]);
    expect(stored.slice(3).every((at) => Number.isInteger(at) && at >= before)).toBe(true);
  });
});

describe('open pages', () => {
  it('offer refused posts again when a prompt or an ignore list changes, and only then', async () => {
    const { app, toldTabs } = await start(createFakeBrowser({ tabs: [{ id: 4, url: 'https://www.linkedin.com/feed/' }] }));
    await begin(app);
    await vi.waitFor(() => expect(toldTabs).toHaveLength(1));
    const heardAfter = async (/** @type {object} */ next) => {
      toldTabs.length = 0;
      await change(app, next);
      await vi.waitFor(() => expect(toldTabs).toHaveLength(1));
      return toldTabs[0].message;
    };
    expect(await heardAfter({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } })).toMatchObject({ enabled: true, offerAgain: true });
    expect(await heardAfter({ type: 'set', name: 'collectAds', value: true })).toMatchObject({ offerAgain: true });
    expect(await heardAfter({ type: 'ignore', list: 'words', value: 'gardens' })).toMatchObject({ offerAgain: true });
    expect(await heardAfter({ type: 'set', name: 'paused', value: true })).toMatchObject({ enabled: false, offerAgain: false });
    toldTabs.length = 0;
    await change(app, { type: 'edit-prompt', id: 'p', name: 'Robots' });
    await change(app, { type: 'set', name: 'theme', value: 'dark' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(toldTabs).toEqual([]);
  });

  it('hear nothing of the colours that the prompts of an older version get with the next change', async () => {
    const stored = { settings: { hasStarted: true, prompts: [{ id: 'p', text: 'robots' }, { id: 'q', text: 'music' }] } };
    const { app, local, toldTabs } = await start(createFakeBrowser({ stored, tabs: [{ id: 4, url: 'https://www.linkedin.com/feed/' }] }));
    await change(app, { type: 'set', name: 'theme', value: 'dark' });
    expect(local.get('settings').prompts).toMatchObject([{ id: 'p', colour: 0 }, { id: 'q', colour: 1 }]);
    await new Promise((resolve) => setTimeout(resolve, 20)); // time in which they would hear of it
    expect(toldTabs).toEqual([]);
  });

  it('are in trouble until a post of the site can be read, also after Chrome has stopped the worker', async () => {
    const fake = createFakeBrowser();
    const troubled = async (/** @type {any} */ { app }) => (await send(app, { type: MESSAGE.GET_STATUS })).status.troubledSites;
    const first = await start(fake);
    await begin(first.app);
    for (const address of [FEED.url, 'https://www.linkedin.com/in/ada/']) await send(first.app, { type: MESSAGE.PAGE_TROUBLE }, page(address));
    expect(await troubled(first)).toEqual(['linkedin.com']);
    const second = await start(fake);
    expect(await troubled(second)).toEqual(['linkedin.com']);
    await offer(second.app, post('robots'));
    expect(await troubled(second)).toEqual([]);
    expect(await troubled(await start(fake))).toEqual([]);
  });

  it('are not in trouble while they are not read anyway', async () => {
    const { app } = await start();
    await send(app, { type: MESSAGE.PAGE_TROUBLE }, FEED);
    expect(app.status.current.troubledSites).toEqual([]);
  });
});

describe('while posts are being read', () => {
  const SLOW = (/** @type {string} */ text) => text.includes('slow');

  it('a prompt can change: all of them are decided by the new one, and the page offers the others again', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const goOn = hold(app.model, 'readPost', SLOW);
    const answer = offer(app, post('robots'), post('slow gardens'));
    await change(app, { type: 'edit-prompt', id: 'robots', text: 'gardens' });
    goOn();
    expect(await answer).toEqual([POST_STATUS.RETRY, POST_STATUS.COLLECTED]);
    expect((await posts()).map(({ text }) => text)).toEqual(['slow gardens']);
  });

  it('a prompt can change while the model reads the last one', async () => {
    const { app, engine } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const goOn = hold(app.prompts, 'read', (settings = app.settings) => settings.prompts[0].text === 'robots');
    const answer = offer(app, post('robots'), post('gardens'));
    await vi.waitFor(() => expect(engine.reads).toContain('gardens'));
    await change(app, { type: 'edit-prompt', id: 'robots', text: 'gardens' });
    goOn();
    expect(await answer).toEqual([POST_STATUS.RETRY, POST_STATUS.COLLECTED]);
  });

  it('the person can pause: nothing is stored', async () => {
    const { app, posts } = await start();
    await begin(app);
    const goOn = hold(app.model, 'readPost');
    const answer = offer(app, post('robots'));
    await change(app, { type: 'set', name: 'paused', value: true });
    goOn();
    expect(await answer).toEqual([POST_STATUS.RETRY]);
    expect(await posts()).toEqual([]);
  });

  it('the person can ignore somebody', async () => {
    const { app, posts } = await start();
    await begin(app);
    const goOn = hold(app.model, 'readPost');
    const reading = vi.spyOn(app.model, 'readPost');
    const answer = offer(app, post('robots', { author: 'Bob' }), post('trains'));
    await vi.waitFor(() => expect(reading).toHaveBeenCalled());
    await change(app, { type: 'ignore', list: 'authors', value: 'bob' });
    goOn();
    await answer;
    expect((await posts()).map(({ text }) => text)).toEqual(['trains']);
  });

  it('the person can remove one of them: it does not come back', async () => {
    const { app, posts } = await start();
    await begin(app);
    const seen = post('robots');
    await offer(app, seen);
    const goOn = hold(app.model, 'readPost');
    const answer = offer(app, { ...seen, text: 'robots, and everything there is to say about them' });
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] });
    goOn();
    expect(await answer).toEqual([POST_STATUS.IGNORED]);
    expect(await posts()).toEqual([]);
  });

  it('a change that comes after the decision is not missed either', async () => {
    const { app, engine } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const goOn = hold(app.collection, 'save');
    const answer = offer(app, post('robots'), post('gardens'));
    await vi.waitFor(() => expect(engine.reads).toContain('gardens'));
    await addPrompt(app, 'gardens');
    goOn();
    expect(await answer).toEqual([POST_STATUS.COLLECTED, POST_STATUS.RETRY]);
  });

  it('five tabs can send posts at once: every one is stored', async () => {
    const { app, posts } = await start();
    await begin(app);
    const tabs = Array.from({ length: 5 }, (_, tab) => Array.from({ length: 5 }, (_, i) => post(`robots ${tab} ${i}`)));
    await Promise.all(tabs.map((seen) => offer(app, ...seen)));
    expect((await posts()).map(({ key }) => key).sort()).toEqual(tabs.flat().map(({ key }) => key).sort());
  });

  it('two tabs can show the same post: it is stored once', async () => {
    const { app, posts } = await start();
    await begin(app);
    const seen = post('robots');
    expect(await Promise.all([offer(app, seen), offer(app, seen)])).toEqual([[POST_STATUS.COLLECTED], [POST_STATUS.COLLECTED]]);
    expect(await posts()).toHaveLength(1);
  });
});

describe('a post that is stored already', () => {
  it('is left alone when it is shown again', async () => {
    const { app, engine, told } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const seen = [post('robots'), post('nearly robots')];
    const answer = [POST_STATUS.COLLECTED, POST_STATUS.POSSIBLE];
    expect(await offer(app, ...seen)).toEqual(answer);
    engine.reads.length = 0;
    told.length = 0;
    expect(await offer(app, ...seen)).toEqual(answer);
    expect([engine.reads, told]).toEqual([[], []]);
  });

  it('gets what was missing, its author, its address or a better key, and is not read again', async () => {
    const { app, posts, engine } = await start();
    await begin(app);
    const seen = post('robots', { key: 't:robots', author: '', url: '' });
    await offer(app, seen);
    engine.reads.length = 0;
    for (const [field, value] of Object.entries({ author: 'Ada', url: 'https://www.linkedin.com/feed/update/urn:li:activity:1', key: 'li:urn:li:activity:1' })) {
      seen[field] = value;
      expect(await offer(app, seen)).toEqual([POST_STATUS.COLLECTED]);
      expect(await posts()).toMatchObject([{ [field]: value, vector: expect.any(Int8Array) }]);
    }
    expect(engine.reads).toEqual([]);
  });

  it('is judged by all its words, not by the beginning a feed shows', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'gardens');
    await change(app, { type: 'set', name: 'rememberSkipped', value: true });
    const seen = post('robots and music and trains and cooking, but no vegetables', { author: '' });
    expect(await offer(app, seen)).toEqual([POST_STATUS.SKIPPED]);
    expect(await offer(app, { ...seen, text: 'gardens …', author: 'Ada' })).toEqual([POST_STATUS.SKIPPED]);
    expect(await posts()).toMatchObject([{ collected: false, author: 'Ada' }]);
  });

  it('is collected when it is seen again after the last prompt is gone', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await change(app, { type: 'set', name: 'rememberSkipped', value: true });
    const seen = post('gardens');
    await offer(app, seen);
    await change(app, { type: 'remove-prompt', id: 'robots' });
    expect(await offer(app, seen)).toEqual([POST_STATUS.COLLECTED]);
    expect(await posts()).toMatchObject([{ collected: true }]);
  });
});

describe('posts the model has not read yet', () => {
  /** A collection of unread posts: everything was collected while the model did not work. @param {number} count */
  async function startWithUnread(count) {
    const started = await start();
    const { app, engine } = started;
    await begin(app);
    engine.fails = true;
    for (let i = 0; i < count; i += 8) await offer(app, ...Array.from({ length: Math.min(8, count - i) }, (_, k) => post(`robots ${i + k}`)));
    engine.fails = false;
    return started;
  }
  const unreadPosts = async (/** @type {any} */ posts) => (await posts()).filter((/** @type {any} */ { vector }) => !vector).length;

  it('are read later, and the panel hears how many are left', async () => {
    const { app, posts, told } = await startWithUnread(40);
    expect(await unreadPosts(posts)).toBe(40);
    const report = vi.spyOn(app.status, 'set');
    await app.collector.readUnread();
    expect(await unreadPosts(posts)).toBe(0);
    expect([...new Set(report.mock.calls.flatMap(([{ unread = [] }]) => unread))]).toEqual([40, 24, 8, 0]);
    expect(told.filter(({ type, rows }) => type === MESSAGE.CHANGED && rows).slice(-3).flatMap(({ rows }) => rows)).toHaveLength(40);
  });

  it('are read once, however often somebody asks', async () => {
    const { app, engine } = await startWithUnread(40);
    await Promise.all([app.collector.readUnread(), app.collector.readUnread(), app.collector.readUnread()]);
    expect(engine.reads).toHaveLength(40);
  });

  it('keep what was read from their whole text, when a page shows it meanwhile', async () => {
    const { app, posts } = await startWithUnread(1);
    const [{ key }] = await posts();
    const isBeginning = vi.fn((/** @type {string} */ text) => text === 'robots 0');
    const goOn = hold(app.model, 'readPost', isBeginning);
    const reading = app.collector.readUnread();
    await vi.waitFor(() => expect(isBeginning).toHaveBeenCalled());
    await offer(app, post('robots 0 and the gardens they look after', { key }));
    const [whole] = await posts();
    goOn();
    await reading;
    expect(whole.vector).toBeTruthy();
    expect(await posts()).toEqual([whole]);
  });

  it('let a click in the panel in between two of them', async () => {
    const { app, engine } = await startWithUnread(16);
    const reading = app.collector.readUnread();
    await vi.waitFor(() => expect(engine.reads).not.toEqual([]), { interval: 1 });
    expect(engine.reads.length).toBeLessThan(16);
    await reading;
  });

  it('are read to the end, although Chrome stops a worker that does nothing else for 30 seconds', async () => {
    const { app, browser } = await startWithUnread(1);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const signOfLife = vi.spyOn(browser.runtime, 'getPlatformInfo');
    const goOn = hold(app.model, 'readPost');
    const reading = app.collector.readUnread();
    for (let i = 0; i < 4; i++) {
      signOfLife.mockClear();
      vi.advanceTimersByTime(29_000);
      expect(signOfLife).toHaveBeenCalled();
    }
    goOn();
    await reading;
    signOfLife.mockClear();
    vi.advanceTimersByTime(60_000);
    expect(signOfLife).not.toHaveBeenCalled();
  });

  it('are not read any more when everything is erased, and do not come back', async () => {
    const { app, posts, engine } = await startWithUnread(40);
    const goOn = hold(app.model, 'readPost', (text) => text === 'robots 30');
    const reading = app.collector.readUnread();
    await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(5));
    await send(app, { type: MESSAGE.ERASE_EVERYTHING });
    goOn();
    await reading;
    expect(engine.reads.length).toBeLessThanOrEqual(16);
    expect(await posts()).toEqual([]);
    await vi.waitFor(() => expect(app.status.current.unread).toBe(0));
  });

  it('go on being read after Chrome has stopped the worker', async () => {
    const { app, browser, posts } = await startWithUnread(20);
    hold(app.model, 'readPost');
    void app.collector.readUnread();
    await start(/** @type {any} */ ({ browser }));
    await vi.waitFor(async () => expect(await unreadPosts(posts)).toBe(0));
  });
});

describe('what the model reads from the prompts', () => {
  const knownPrompts = async (/** @type {any} */ app) => Object.keys((await readNote(app.database, NOTE.PROMPTS)) ?? {}).sort();

  it('is not lost when posts arrive while a new prompt is being saved', async () => {
    const { app, browser, engine } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    const goOn = hold(browser.storage.local, 'set');
    const adding = addPrompt(app, 'gardens');
    await vi.waitFor(() => expect(engine.reads).toContain('gardens'));
    await offer(app, post('robots at work'));
    goOn();
    await adding;
    expect(await knownPrompts(app)).toEqual([fingerprint('robots'), fingerprint('gardens')].sort());
  });

  it('is found by an open panel when it comes later', async () => {
    const { app, engine, told } = await start();
    await begin(app);
    engine.fails = true;
    await addPrompt(app, 'robots');
    expect(await knownPrompts(app)).toEqual([]);
    engine.fails = false;
    told.length = 0;
    await offer(app, post('gardens'));
    expect(await knownPrompts(app)).toEqual([fingerprint('robots')]);
    expect(told).toContainEqual({ type: MESSAGE.CHANGED, settings: true });
  });

  it('is there right after a start, before any page is open', async () => {
    const { app } = await start(createFakeBrowser({ stored: { settings: { prompts: [{ id: 'p', text: 'robots' }] } } }));
    await vi.waitFor(async () => expect(await knownPrompts(app)).toEqual([fingerprint('robots')]));
  });

  it('is read once, also when several pages send posts right after a start', async () => {
    const { app, engine } = await start(createFakeBrowser({ stored: { settings: { hasStarted: true, prompts: [{ id: 'p', text: 'robots' }] } } }));
    await Promise.all([offer(app, post('gardens')), offer(app, post('music'))]);
    expect(engine.reads.filter((text) => text === 'robots')).toEqual(['robots']);
  });

  it('is thrown away with the prompt', async () => {
    const { app } = await start();
    await addPrompt(app, 'robots');
    await change(app, { type: 'remove-prompt', id: 'robots' });
    await addPrompt(app, 'gardens');
    expect(await knownPrompts(app)).toEqual([fingerprint('gardens')]);
  });
});

describe('Chrome stops the worker whenever it likes', () => {
  /** What a person does in an hour, one step at a time. */
  const story = [
    begin,
    (app) => addPrompt(app, 'robots'),
    (app) => offer(app, { key: 'li:urn:li:activity:1', text: 'robots at work', author: 'Ada' }, { key: 'li:urn:li:activity:2', text: 'nearly robots' }, { key: 'li:urn:li:activity:3', text: 'gardens' }),
    (app) => change(app, { type: 'set', name: 'rememberSkipped', value: true }),
    (app) => offer(app, { key: 'li:urn:li:activity:3', text: 'gardens' }, { key: 'li:urn:li:activity:4', text: 'music' }),
    (app) => addPrompt(app, 'gardens'),
    (app) => app.tidy.run(),
    (app) => send(app, { type: MESSAGE.SET_FAVOURITE, rows: [1], favourite: true }),
    (app) => send(app, { type: MESSAGE.REMOVE_POSTS, rows: [2] }),
    (app) => change(app, { type: 'ignore', list: 'authors', value: 'Bob' }),
    (app) => offer(app, { key: 'li:urn:li:activity:2', text: 'nearly robots' }, { key: 'li:urn:li:activity:5', text: 'gardens in spring', author: 'Bob' }, { key: 'li:urn:li:activity:6', text: 'gardens in autumn', author: 'Ada' }),
    (app) => change(app, { type: 'edit-prompt', id: 'robots', text: 'trains' }),
    (app) => change(app, { type: 'set', name: 'paused', value: true }),
    (app) => offer(app, { key: 'li:urn:li:activity:7', text: 'trains' }),
    (app) => app.tidy.run()
  ];

  /** @param {boolean} isStopped   between all steps */
  async function play(isStopped) {
    globalThis.indexedDB = new IDBFactory();
    const fake = createFakeBrowser();
    let { app } = await start(fake);
    const answers = [];
    for (const step of story) {
      if (isStopped) ({ app } = await start(fake));
      const answer = await step(app);
      answers.push(answer?.undo ? { ...answer, undo: 'a number' } : answer);
    }
    const posts = (await readAllPosts(app.database)).map(({ at, ...facts }) => facts);
    return { answers, posts, settings: fake.local.get('settings'), prompts: await readNote(app.database, NOTE.PROMPTS) };
  }

  it('and everything ends the same', async () => {
    const story = await play(false);
    expect(story.posts.map(({ text, collected }) => [text, collected])).toEqual([['robots at work', true], ['gardens', true], ['music', false], ['gardens in autumn', true]]);
    expect(await play(true)).toEqual(story);
  });
});

