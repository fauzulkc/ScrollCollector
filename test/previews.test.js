import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPreview } from '../lib/collection/database.js';
import { MESSAGE } from '../lib/messages.js';
import { DEFAULT_SITES } from '../lib/sites.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const LINKEDIN = page('https://www.linkedin.com/feed/');
const PICTURE = 'https://media.licdn.com/dms/image/one.jpg';
/** Largest preview, in bytes. */
const LIMIT = 32_768;

/** Sizes of the drawn versions, in bytes: `sizeOf(width, height, quality)`. */
let sizeOf;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  sizeOf = () => 20_000;
  vi.stubGlobal('createImageBitmap', async (/** @type {Blob} */ picture) => {
    const [width, height] = (await picture.text()).split('x').map(Number);
    if (!width) throw new Error('cannot be drawn');
    return { width, height, close() {} };
  });
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(width, height) { Object.assign(this, { width, height }); }
    getContext() { return { drawImage() {} }; }
    async convertToBlob({ type, quality }) { return new Blob([new Uint8Array(sizeOf(this.width, this.height, quality))], { type: `${type};${this.width}x${this.height};${quality}` }); }
  });
});

/** An answer of a picture server: a "picture" is its size in words. */
function answer(body, { type = 'image/jpeg', status = 200, url = PICTURE, headers = {} } = {}) {
  return Object.defineProperty(new Response(body, { status, headers: { 'content-type': type, ...headers } }), 'url', { value: url });
}

/** @param {(address: string, options: RequestInit) => Promise<Response>} fetch */
async function start(fetch) {
  const { browser, told, allowed } = createFakeBrowser({ allowed: DEFAULT_SITES.flatMap(({ images }) => images) });
  const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined, fetch: /** @type {any} */ (vi.fn(fetch)) });
  await app.start();
  await send(app, { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'set', name: 'hasStarted', value: true } });
  let number = 0;
  return {
    app,
    told,
    /** What Chrome allows the extension. */
    allowed,
    fetch: vi.mocked(app.environment.fetch),
    /** A page shows a post with a picture. @returns {Promise<number>} its row */
    async collect(image, sender = LINKEDIN, key = `li:urn:li:activity:${++number}`) {
      await send(app, { type: MESSAGE.POSTS, posts: [{ key, url: '', author: '', authorUrl: '', text: `gardens ${key}`, ad: false, image }] }, sender);
      return told.findLast((message) => message.type === MESSAGE.CHANGED).rows[0];
    },
    preview: (row) => readPreview(app.database, row)
  };
}

describe('the picture of a post', () => {
  it('is fetched once without saying who asks, made small, stored, and the panel hears of it', async () => {
    const { collect, preview, fetch, told } = await start(async () => answer('1200x800'));
    const row = await collect(PICTURE);
    await vi.waitFor(async () => expect((await preview(row))?.type).toBe('image/webp;480x320;0.8'));
    expect(fetch).toHaveBeenCalledExactlyOnceWith(PICTURE, expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }));
    await vi.waitFor(() => expect(told.at(-1)).toEqual({ type: MESSAGE.CHANGED, rows: [row] }));
    expect(JSON.stringify(told)).not.toContain('one.jpg');
  });

  it('is not asked for where Chrome does not allow it, because the request would name the extension', async () => {
    const { allowed, collect, fetch } = await start(async (url) => answer('1200x800', { url }));
    allowed.splice(allowed.indexOf('https://media.licdn.com/*'), 1);
    await collect(PICTURE);
    const elsewhere = 'https://pbs.twimg.com/media/one.jpg';
    await collect(elsewhere, page('https://x.com/home'), 'x:1');
    await vi.waitFor(() => expect(fetch.mock.calls.map(([address]) => address)).toEqual([elsewhere]));
  });

  it('waits until a person who has updated knows about pictures', async () => {
    const { app, collect, fetch } = await start(async () => answer('1200x800'));
    await send(app, { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'set', name: 'hasNews', value: true } });
    await collect(PICTURE);
    await send(app, { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'set', name: 'hasNews', value: false } });
    await collect(PICTURE);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  });

  it('gets the best version that is small enough', async () => {
    const { collect, preview } = await start(async (address) => answer(/** @type {string} */ (address.split('/').at(-1)), { url: address }));
    const from = (/** @type {string} */ size) => collect(`https://media.licdn.com/${size}`);
    sizeOf = (width, _height, quality) => (width > 320 ? 40_000 : quality > 0.6 ? LIMIT + 1 : LIMIT);
    const wide = await from('3000x1000');
    await vi.waitFor(async () => expect((await preview(wide))?.type).toBe('image/webp;320x107;0.6'));
    sizeOf = () => 100;
    const small = await from('100x50');
    await vi.waitFor(async () => expect((await preview(small))?.type).toBe('image/webp;100x50;0.8'));
    const tower = await from('10x48000');
    await vi.waitFor(async () => expect((await preview(tower))?.type).toBe('image/webp;1x480;0.8'));
  });

  it('is not stored when it cannot be used, and the next one is', async () => {
    const answers = {
      'https://media.licdn.com/page': () => answer('<html>', { type: 'text/html' }),
      'https://media.licdn.com/drawing': () => answer('<svg/>', { type: 'image/svg+xml' }),
      'https://media.licdn.com/gone': () => answer('100x100', { status: 404 }),
      'https://media.licdn.com/moved': () => answer('100x100', { url: 'https://tracker.example/pixel' }),
      'https://media.licdn.com/says-it-is-large': () => answer('100x100', { headers: { 'content-length': String(20 * 1024 * 1024) } }),
      'https://media.licdn.com/is-large': () => answer(new Uint8Array(9 * 1024 * 1024)),
      'https://media.licdn.com/broken': () => answer('nonsense'),
      'https://media.licdn.com/offline': () => { throw new TypeError('Failed to fetch'); }
    };
    const { collect, preview, fetch } = await start(async (address) => (answers[address] ?? (() => answer('100x100', { url: address })))());
    const refused = [];
    for (const address of Object.keys(answers)) refused.push(await collect(address));
    for (const address of ['https://www.linkedin.com/feed/', 'https://pbs.twimg.com/one.jpg', 'https://media.licdn.com.evil.example/one.jpg', 'https://']) refused.push(await collect(address));
    const last = await collect(PICTURE);
    await vi.waitFor(async () => expect(await preview(last)).toBeTruthy());
    for (const row of refused) expect(await preview(row)).toBe(undefined);
    expect(fetch.mock.calls.map(([address]) => address)).toEqual([...Object.keys(answers), PICTURE]);
  });

  it('that does not get small enough is not stored', async () => {
    const { collect, preview } = await start(async (address) => answer(/** @type {string} */ (address.split('/').at(-1)), { url: address }));
    sizeOf = (width) => (width >= 320 ? LIMIT + 1 : 100);
    const row = await collect('https://media.licdn.com/1200x800');
    const next = await collect('https://media.licdn.com/200x100');
    await vi.waitFor(async () => expect(await preview(next)).toBeTruthy());
    expect(await preview(row)).toBe(undefined);
  });

  it('comes from the servers of the site of the post, and other sites have none', async () => {
    const { collect, preview, fetch, app } = await start(async (address) => answer('100x100', { url: address }));
    await send(app, { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'set-site', host: 'example.com', enabled: true } });
    await collect('https://media.licdn.com/one.jpg', page('https://example.com/blog'), 'u:https://example.com/one');
    await collect('https://media.licdn.com/one.jpg', page('https://x.com/home'), 'x:1');
    const photo = await collect('https://scontent-ams2-1.cdninstagram.com/v/one.jpg', page('https://www.instagram.com/'), 'ig:1');
    await vi.waitFor(async () => expect(await preview(photo)).toBeTruthy());
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('many pictures', () => {
  it('come one after the other; of more than 100 that wait, the one that waited longest is given up', async () => {
    let running = 0;
    let most = 0;
    const { app, preview } = await start(async (address) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve));
      running--;
      return answer('100x100', { url: address });
    });
    const rows = await app.collection.save(Array.from({ length: 102 }, (_, i) => ({ key: `li:${i}`, contentKey: `${i}`, site: 'linkedin.com', url: '', author: '', authorUrl: '', text: 'gardens', at: i, ad: false, collected: true, favourite: false, kept: false, topic: null, vector: null, familiar: false, answers: {} })));
    for (const row of rows) app.previews.add(row, `https://media.licdn.com/${row}`);
    await vi.waitFor(async () => expect(await preview(Number(rows.at(-1)))).toBeTruthy(), 4000);
    expect(most).toBe(1);
    // The first one was on its way already, so the second one had waited longest.
    expect(await Promise.all(rows.slice(0, 3).map(async (row) => Boolean(await preview(row))))).toEqual([true, false, true]);
  });

  it('a post that has its picture, or is gone, is not asked for again', async () => {
    const { app, collect, preview, fetch } = await start(async () => answer('100x100'));
    const row = await collect(PICTURE);
    await vi.waitFor(async () => expect(await preview(row)).toBeTruthy());
    app.previews.add(row, PICTURE);
    app.previews.add(row + 5, PICTURE);
    const next = await collect(PICTURE);
    await vi.waitFor(async () => expect(await preview(next)).toBeTruthy());
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a post that is removed while its picture is on the way gets none', async () => {
    let letItArrive = () => {};
    const { app, collect, preview, told } = await start(async () => {
      await new Promise((resolve) => { letItArrive = () => resolve(undefined); });
      return answer('100x100');
    });
    const row = await collect(PICTURE);
    await vi.waitFor(() => expect(app.environment.fetch).toHaveBeenCalled());
    await app.collection.remove([row]);
    const before = told.length;
    letItArrive();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await preview(row)).toBe(undefined);
    expect(told.slice(before).filter((message) => message.type === MESSAGE.CHANGED)).toEqual([]);
  });
});
