import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAllPosts, readNote, NOTE } from '../lib/collection/database.js';
import { MESSAGE, POST_STATUS } from '../lib/messages.js';
import { createApp } from '../worker/app.js';
import { planTidying, MAXIMUM_COLLECTED } from '../worker/tidy.js';
import { createFakeBrowser, page, PANEL, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://www.linkedin.com/feed/');
let number = 0;
const post = (text, more = {}) => ({ key: `li:urn:li:activity:${7000 + ++number}`, url: `https://www.linkedin.com/feed/update/urn:li:activity:${7000 + number}/`, author: 'Ada', authorUrl: '', text, ad: false, image: '', ...more });

async function start(options = {}) {
  const fake = createFakeBrowser(options);
  const engine = createFakeEngine();
  const app = createApp({ browser: fake.browser, loadEngine: engine.load, LanguageModel: undefined });
  await app.start();
  return { ...fake, app, engine, posts: () => readAllPosts(app.database) };
}
const change = (app, value) => send(app, { type: MESSAGE.CHANGE_SETTINGS, change: value });
const addPrompt = (app, text, more = {}) => change(app, { type: 'add-prompt', prompt: { id: text, text, ...more } });
const offer = (app, ...posts) => send(app, { type: MESSAGE.POSTS, posts }, FEED).then((answer) => answer.results);
const begin = (app) => change(app, { type: 'set', name: 'hasStarted', value: true });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => vi.useRealTimers());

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

  it('asks the page to come back when the model fails, and stores nothing', async () => {
    const { app, posts, engine } = await start();
    await begin(app);
    engine.fails = true;
    await addPrompt(app, 'robots');
    const seen = post('robots');
    expect(await offer(app, seen)).toEqual([POST_STATUS.RETRY]);
    expect(await posts()).toEqual([]);
    expect(app.status.current.model.state).toBe('failed');
    engine.fails = false;
    expect(await offer(app, seen)).toEqual([POST_STATUS.COLLECTED]);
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

  it('refuses malformed posts', async () => {
    const { app, posts } = await start();
    await begin(app);
    expect(await offer(app, null, { key: 7, text: 'robots' }, { key: 'x:1' }, { key: 'k'.repeat(400), text: 'robots' }, post('music', { url: 'javascript:alert(1)', authorUrl: 'data:text/html,x' }))).toEqual([POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.IGNORED, POST_STATUS.COLLECTED]);
    expect((await posts()).map(({ url, authorUrl }) => [url, authorUrl])).toEqual([['', '']]);
  });
});

describe('who may ask what', () => {
  it('takes posts from pages only and commands from the panel only', async () => {
    const { app } = await start();
    await expect(send(app, { type: MESSAGE.POSTS, posts: [] }, PANEL)).rejects.toThrow();
    await expect(send(app, { type: MESSAGE.ERASE_EVERYTHING }, FEED)).rejects.toThrow();
    await expect(send(app, { type: 'constructor' })).rejects.toThrow();
    await expect(send(app, { type: MESSAGE.GET_STATUS }, { ...PANEL, id: 'somebody-else' })).rejects.toThrow();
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

  it('erases everything but the settings', async () => {
    const { app, posts } = await start();
    await begin(app);
    await addPrompt(app, 'robots');
    await offer(app, post('robots'));
    await send(app, { type: MESSAGE.ERASE_EVERYTHING });
    expect(await posts()).toEqual([]);
    expect(app.settings.prompts).toHaveLength(1);
    expect(await offer(app, post('robots'))).toEqual([POST_STATUS.COLLECTED]);
  });

  it('restores posts from a file once', async () => {
    const { app, posts } = await start();
    const saved = { key: 'x:1', site: 'x.com', url: 'https://x.com/a/status/1', author: 'A', authorUrl: '', text: 'robots', at: 5, ad: false, favourite: true, kept: false, topic: 't2' };
    expect(await send(app, { type: MESSAGE.RESTORE_POSTS, posts: [saved, { text: 'no key' }] })).toEqual({ ok: true, added: 1 });
    expect(await send(app, { type: MESSAGE.RESTORE_POSTS, posts: [saved] })).toEqual({ ok: true, added: 0 });
    expect((await posts()).map(({ at, favourite, topic, collected }) => ({ at, favourite, topic, collected }))).toEqual([{ at: 5, favourite: true, topic: 't2', collected: true }]);
  });
});

describe('sites the person added', () => {
  it('are read once Chrome allows it, and told when that ends', async () => {
    const tabs = [{ id: 3, url: 'https://blog.example.com/post' }, { id: 4, url: 'https://www.linkedin.com/feed/' }];
    const { app, allowed, scripts, started, toldTabs } = await start({ tabs });
    await begin(app);
    await change(app, { type: 'set-site', host: 'example.com', enabled: true });
    expect(scripts()).toEqual([]);
    allowed.push('https://example.com/*', 'https://*.example.com/*', 'http://example.com/*', 'http://*.example.com/*');
    await app.pages.accessChanged();
    expect(scripts()).toMatchObject([{ id: 'added-sites', js: ['content.js'], persistAcrossSessions: true }]);
    expect(started).toEqual([3]);
    await change(app, { type: 'set', name: 'paused', value: true });
    await vi.waitFor(() => expect(toldTabs.filter(({ message }) => message.enabled === false).map(({ id }) => id)).toEqual(expect.arrayContaining([3, 4])));
    allowed.length = 0;
    await app.pages.accessChanged();
    expect(scripts()).toEqual([]);
  });
});

describe('open pages', () => {
  it('offer refused posts again when a prompt or an ignore list changes, and only then', async () => {
    const { app, toldTabs } = await start({ tabs: [{ id: 4, url: 'https://www.linkedin.com/feed/' }] });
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

  it('are no longer in trouble once a post of the site can be read', async () => {
    const { app } = await start();
    await begin(app);
    await send(app, { type: MESSAGE.PAGE_TROUBLE }, FEED);
    expect(app.status.current.troubledSites).toEqual(['linkedin.com']);
    await offer(app, post('robots'));
    expect(app.status.current.troubledSites).toEqual([]);
  });
});

describe('tidying', () => {
  const settings = { strictness: 'balanced', rememberSkipped: false };
  const stored = (row, more = {}) => ({ row, at: row, collected: true, favourite: false, kept: false, vector: new Int8Array(384), familiar: true, answers: {}, ...more });

  it('never drops favourites or kept posts, and takes the oldest first', () => {
    const posts = Array.from({ length: MAXIMUM_COLLECTED + 3 }, (_, i) => stored(i + 1, i === 0 ? { favourite: true } : i === 1 ? { kept: true } : {}));
    expect(planTidying(/** @type {any} */ (posts), [], /** @type {any} */ (settings), 0)).toEqual({ collect: [], drop: [5, 4, 3] });
  });

  it('drops remembered posts after two weeks', () => {
    const old = stored(1, { collected: false });
    const day = 24 * 60 * 60 * 1000;
    expect(planTidying(/** @type {any} */ ([old]), [], /** @type {any} */ (settings), 13 * day).drop).toEqual([]);
    expect(planTidying(/** @type {any} */ ([old]), [], /** @type {any} */ (settings), 15 * day).drop).toEqual([1]);
  });
});
