/** Who may ask the worker what: a web page can only offer posts, and nobody else is heard at all. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE, PAGE_MESSAGES } from '../lib/messages.js';
import { RefusedChange } from '../lib/settings/changes.js';
import { createApp } from '../worker/app.js';
import { createRouter, Refusal } from '../worker/router.js';
import { createFakeBrowser, page, PANEL, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://www.linkedin.com/feed/');
const PANEL_MESSAGES = Object.values(MESSAGE).filter((type) => !PAGE_MESSAGES.includes(type));
/** Senders that are neither a page the extension reads nor the panel. */
const STRANGERS = {
  'another extension': { ...PANEL, id: 'somebody-else', url: 'chrome-extension://somebody-else/panel.html' },
  'another extension that names our panel': { ...PANEL, id: 'somebody-else' },
  'nobody': {}
};

/** A router with a handler for every message there is. @param {Record<string, any>} [handlers] */
function routerWith(handlers = Object.fromEntries(Object.values(MESSAGE).map((type) => [type, () => ({ type })]))) {
  const { browser } = createFakeBrowser();
  const app = /** @type {any} */ ({ environment: { browser }, ready: Promise.resolve(), model: { giveWayTo() {} } });
  return { onMessage: createRouter(app, handlers) };
}
const NOBODY = 'nobody answered';
/** @param {any} app @param {any} message @param {any} sender */
const answerTo = (app, message, sender) => send(app, message, sender).catch((error) => error.message.slice(0, NOBODY.length));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => vi.restoreAllMocks());

describe('messages', () => {
  it.each(PAGE_MESSAGES)('%s is heard from a page only', async (type) => {
    const router = routerWith();
    expect(await answerTo(router, { type }, FEED)).toEqual({ ok: true, type });
    for (const sender of [PANEL, ...Object.values(STRANGERS)]) expect(await answerTo(router, { type }, sender)).toBe(NOBODY);
  });

  it.each(PANEL_MESSAGES)('%s is heard from the panel only', async (type) => {
    const router = routerWith();
    // The panel can also be opened in a tab.
    for (const sender of [PANEL, { ...PANEL, tab: { id: 7 } }]) expect(await answerTo(router, { type }, sender)).toEqual({ ok: true, type });
    const pretenders = ['https://example.com/chrome-extension://scrollcollector/panel.html', 'https://example.com/?chrome-extension://scrollcollector/', 'chrome-extension://scrollcollector.example.com/panel.html', '', undefined].map((url) => ({ ...FEED, url }));
    for (const sender of [FEED, ...pretenders, ...Object.values(STRANGERS)]) expect(await answerTo(router, { type }, sender), JSON.stringify(sender)).toBe(NOBODY);
  });

  it('that do not exist are not heard', async () => {
    const router = routerWith();
    for (const message of [undefined, null, 'POSTS', 7, [], {}, { type: undefined }, { type: 7 }, { type: ['POSTS'] }, { type: 'posts' }, { type: 'constructor' }, { type: '__proto__' }, { type: 'toString' }]) {
      for (const sender of [PANEL, FEED]) expect(await send(router, /** @type {any} */ (message), sender).catch(() => NOBODY)).toBe(NOBODY);
    }
  });
});

describe('answers', () => {
  const failingWith = (/** @type {Error} */ error) => routerWith({ [MESSAGE.GET_STATUS]: () => Promise.reject(error) });

  it('explain what was refused', async () => {
    for (const error of [new Refusal('It is too late.'), new RefusedChange('This prompt exists already.')]) expect(await send(failingWith(error), { type: MESSAGE.GET_STATUS })).toEqual({ ok: false, error: error.message });
  });

  it('do not show a person what only a programmer understands', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await send(failingWith(new TypeError('x is undefined')), { type: MESSAGE.GET_STATUS })).toEqual({ ok: false, error: 'Something went wrong. Please try again.', mayWorkNow: true });
    expect(report).toHaveBeenCalledOnce();
  });

  it('wait until settings and collection are open', async () => {
    const { browser } = createFakeBrowser({ stored: { settings: { hasStarted: true } } });
    const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    const answer = send(app, { type: MESSAGE.PAGE_READY }, FEED);
    await app.start();
    expect(await answer).toEqual({ ok: true, enabled: true });
  });

  it('come even when the collection cannot be opened, and say so', async () => {
    const upgrade = { state: 'failed', error: 'Your collection could not be opened, perhaps because this computer has no free space left.' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('disk full');
    });
    const { browser, told } = createFakeBrowser();
    const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    await expect(app.start()).rejects.toThrow('disk full');
    expect(await send(app, { type: MESSAGE.GET_STATUS })).toMatchObject({ ok: true, status: { upgrade } });
    expect(await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [1] })).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(told.at(-1)?.status.upgrade).toEqual(upgrade));
  });
});
