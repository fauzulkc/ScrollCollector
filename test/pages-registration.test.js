/** Where the page reader runs: on added sites as soon as Chrome allows it, also in tabs that are open already. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answerFor, sharedName } from '../content/linkedin-bridge.js';
import { MESSAGE, POST_STATUS } from '../lib/messages.js';
import { DEFAULT_SITES, EVERY_PAGE, pagesOf } from '../lib/sites.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const BLOG = { id: 3, url: 'https://blog.example.com/post' };
const LINKEDIN = { id: 4, url: 'https://www.linkedin.com/feed/' };
const OTHER = { id: 5, url: 'https://other.example.org/' };
const KNOWN_PAGES = DEFAULT_SITES.flatMap((site) => site.pages);
const added = (/** @type {string[]} */ ...hosts) => ({ settings: { hasStarted: true, sites: hosts.map((host) => ({ host, enabled: true })) } });

/**
 * A browser that refuses what Chrome refuses, and hides what Chrome hides.
 * @param {Parameters<typeof createFakeBrowser>[0] & { isFirstStart?: boolean }} options   `isFirstStart`: the extension has just been installed, updated or switched on
 */
function strictBrowser({ isFirstStart = false, ...options }) {
  const fake = createFakeBrowser({ tabs: [BLOG, LINKEDIN, OTHER], ...options });
  if (!isFirstStart) fake.session.set('hasReachedTabs', true);
  const { scripting, tabs } = fake.browser;
  const { query } = tabs;
  const isShown = (/** @type {{ url: string }} */ { url }) => [...KNOWN_PAGES, ...fake.allowed].some((pattern) => new URLPattern(pattern).test(url));
  tabs.query = async (/** @type {{ url?: string[] }} */ filter) => {
    const found = await query(filter);
    return filter.url ? found.filter(isShown) : found.map((/** @type {any} */ tab) => (isShown(tab) ? tab : { ...tab, url: undefined }));
  };
  const isRegistered = (/** @type {string} */ id) => fake.scripts().some((script) => script.id === id);
  const { executeScript, registerContentScripts, updateContentScripts, unregisterContentScripts } = scripting;
  // A page keeps the first name that it is given.
  scripting.executeScript = async (/** @type {any} */ script) => {
    await executeScript(script);
    return [{ result: script.args?.[0] }];
  };
  scripting.registerContentScripts = async (/** @type {any[]} */ scripts) => {
    for (const { id } of scripts) if (isRegistered(id)) throw new Error(`Duplicate script ID '${id}'`);
    await registerContentScripts(scripts);
  };
  scripting.updateContentScripts = async (/** @type {any[]} */ scripts) => {
    for (const { id } of scripts) if (!isRegistered(id)) throw new Error(`Script with ID '${id}' does not exist`);
    await updateContentScripts(scripts);
  };
  scripting.unregisterContentScripts = async (/** @type {any} */ { ids }) => {
    for (const id of ids) if (!isRegistered(id)) throw new Error(`Nonexistent script ID '${id}'`);
    await unregisterContentScripts({ ids });
  };
  return fake;
}
/** What a tab heard last about being read. @param {ReturnType<typeof createFakeBrowser>} fake @param {{ id: number }} tab */
const lastTold = (fake, tab) => fake.toldTabs.findLast(({ id }) => id === tab.id)?.message;
/** A worker as Chrome starts it for an event, before it has read anything. @param {ReturnType<typeof createFakeBrowser>} fake */
const wake = (fake) => createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
const change = (/** @type {any} */ app, /** @type {object} */ value) => send(app, { type: MESSAGE.CHANGE_SETTINGS, change: value });
const pages = (/** @type {ReturnType<typeof createFakeBrowser>} */ fake) => fake.scripts().flatMap(({ matches }) => matches);

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('a site the person added', () => {
  it('is read from the moment Chrome allows it until the person takes that back', async () => {
    const fake = strictBrowser({ stored: added() });
    const app = wake(fake);
    await app.start();
    await change(app, { type: 'set-site', host: 'example.com', enabled: true });
    expect(pages(fake)).toEqual([]);
    fake.allowed.push(...pagesOf('example.com'));
    fake.told.length = 0;
    await app.pages.accessChanged();
    expect(fake.scripts()).toMatchObject([{ js: ['content.js'], matches: pagesOf('example.com'), persistAcrossSessions: true }]);
    expect(fake.started).toEqual([BLOG.id]);
    expect(fake.told, 'an open panel shows what Chrome allows').toContainEqual({ type: MESSAGE.CHANGED, settings: true });
    fake.allowed.length = 0;
    await app.pages.accessChanged();
    expect(fake.scripts()).toEqual([]);
    expect(lastTold(fake, BLOG)).toMatchObject({ type: MESSAGE.PAGE_STATE, enabled: false });
    expect(lastTold(fake, LINKEDIN)).toMatchObject({ type: MESSAGE.PAGE_STATE, enabled: true });
  });

  it('is read in its open tab although the worker was asleep when the person allowed it', async () => {
    const fake = strictBrowser({ stored: added('example.com'), allowed: [...pagesOf('example.com')] });
    const app = wake(fake);
    await Promise.all([app.start(), app.pages.accessChanged()]);
    await vi.waitFor(() => expect(fake.started).toEqual([BLOG.id]));
    expect([BLOG, LINKEDIN].map((tab) => lastTold(fake, tab)?.enabled), 'no page is told to stop').toEqual([true, true]);
  });

  it('does not start the reader again on the default sites, but one of those that is allowed again gets it at once', async () => {
    const fake = strictBrowser({ stored: added() });
    const app = wake(fake);
    await app.start();
    await app.pages.accessChanged(pagesOf('example.com'));
    expect(fake.started).toEqual([]);
    const start = vi.spyOn(fake.browser.scripting, 'executeScript');
    for (const origin of ['https://*.linkedin.com/*', 'https://www.linkedin.com/*', 'https://*/*', '<all_urls>']) {
      start.mockClear();
      await app.pages.accessChanged([origin]);
      await vi.waitFor(() => expect(start.mock.calls.map(([script]) => script), origin).toContainEqual({ target: { tabId: LINKEDIN.id }, files: ['content.js'] }));
      expect(new Set(fake.started)).toEqual(new Set([LINKEDIN.id]));
    }
  });

  it('is not read while it is switched off', async () => {
    const fake = strictBrowser({ stored: added('example.com', 'example.org'), allowed: [...pagesOf('example.com'), ...pagesOf('example.org')] });
    const app = wake(fake);
    await app.start();
    await vi.waitFor(() => expect(pages(fake)).toEqual([...pagesOf('example.com'), ...pagesOf('example.org')]));
    await change(app, { type: 'set-site', host: 'example.com', enabled: false });
    await vi.waitFor(() => expect(pages(fake)).toEqual(pagesOf('example.org')));
    const seen = { type: MESSAGE.POSTS, posts: [{ key: 'u:https://blog.example.com/post', text: 'robots' }] };
    expect((await send(app, seen, page(BLOG.url))).results).toEqual([POST_STATUS.IGNORED]);
    await vi.waitFor(() => expect(lastTold(fake, BLOG)).toEqual({ type: MESSAGE.PAGE_STATE, enabled: false, offerAgain: false }));
    await change(app, { type: 'remove-site', host: 'example.org' });
    await vi.waitFor(() => expect(pages(fake)).toEqual([]));
  });
});

describe('every website', () => {
  it('is read once Chrome allows that, but the known sites are left to the manifest', async () => {
    const fake = strictBrowser({ stored: added() });
    const app = wake(fake);
    await app.start();
    await change(app, { type: 'set', name: 'everySite', value: true });
    expect(pages(fake)).toEqual([]);
    fake.allowed.push(...EVERY_PAGE);
    await app.pages.accessChanged();
    expect(fake.scripts()).toMatchObject([{ matches: [...EVERY_PAGE], excludeMatches: KNOWN_PAGES }]);
    await change(app, { type: 'set', name: 'everySite', value: false });
    await vi.waitFor(() => expect(pages(fake)).toEqual([]));
  });
});

describe('once the extension was installed, updated or switched on', () => {
  it('open tabs get a new reader, which replaces the one that has lost its extension', async () => {
    const fake = strictBrowser({ stored: added('example.com'), allowed: [...pagesOf('example.com')], isFirstStart: true });
    await wake(fake).start();
    await vi.waitFor(() => expect(new Set(fake.started)).toEqual(new Set([BLOG.id, LINKEDIN.id])));
    expect(pages(fake)).toEqual(pagesOf('example.com'));

    // Chrome stops the worker and starts it again all the time. Then the readers are still there.
    fake.started.length = 0;
    const next = wake(fake);
    await Promise.all([next.start(), next.pages.reachOpenTabs()]);
    expect(fake.started).toEqual([]);

    // Chrome forgets what was kept for the session when the extension is switched off.
    fake.session.clear();
    await wake(fake).start();
    await vi.waitFor(() => expect(new Set(fake.started)).toEqual(new Set([BLOG.id, LINKEDIN.id])));
  });

  it('an open LinkedIn page first gets the helper that knows which post a card shows, and a name that only it and the reader know', async () => {
    const names = [];
    for (const run of [1, 2]) {
      const fake = strictBrowser({ stored: added(), isFirstStart: true });
      const start = vi.spyOn(fake.browser.scripting, 'executeScript');
      const app = wake(fake);
      await Promise.all([app.start(), app.pages.reachOpenTabs()]);
      const target = { tabId: LINKEDIN.id };
      await vi.waitFor(() => expect(start.mock.calls.map(([script]) => script), `run ${run}`).toEqual([
        { target, func: sharedName, args: [expect.stringMatching(/^[\da-f-]{36}$/)] },
        { target, func: answerFor, args: [start.mock.calls[0][0].args[0]], world: 'MAIN' },
        { target, files: ['content.js'] }
      ]));
      names.push(start.mock.calls[0][0].args[0]);
    }
    expect(names[0]).not.toBe(names[1]);
  });

  it('but no second one, when the page was loaded while the extension ran', async () => {
    const fake = strictBrowser({ stored: added(), isFirstStart: true });
    const start = vi.spyOn(fake.browser.scripting, 'executeScript').mockImplementation(async ({ args }) => [{ result: args && 'the name that is there already' }]);
    const app = wake(fake);
    await Promise.all([app.start(), app.pages.reachOpenTabs()]);
    await vi.waitFor(() => expect(start.mock.calls.map(([{ func, files }]) => func ?? files)).toEqual([sharedName, ['content.js']]));
  });

  it('tabs that Chrome has put to sleep are left alone', async () => {
    const fake = strictBrowser({ stored: added(), tabs: [{ ...LINKEDIN, discarded: true }], isFirstStart: true });
    const app = wake(fake);
    await Promise.all([app.start(), app.pages.reachOpenTabs()]);
    expect(fake.started).toEqual([]);
  });
});

it('several changes at once end with exactly the last one', async () => {
  const fake = strictBrowser({ stored: added(), allowed: [...pagesOf('example.com'), ...pagesOf('example.org')] });
  const app = wake(fake);
  await app.start();
  await Promise.all([
    change(app, { type: 'set-site', host: 'example.com', enabled: true }),
    change(app, { type: 'set-site', host: 'example.org', enabled: true }),
    change(app, { type: 'set-site', host: 'example.com', enabled: false })
  ]);
  await vi.waitFor(() => expect(pages(fake)).toEqual(pagesOf('example.org')));
});
