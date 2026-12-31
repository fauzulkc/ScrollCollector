/**
 * The update as a person has it: an older version leaves its data in the browser's profile, then the new build starts
 * there. The first test uses the released 0.11.0: BUILD.md says how to build it, under "The update from 0.11.0".
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { DEFAULT_SITES } from '../../lib/sites.js';
import { byHand, configurationV3, itemV3, siteV3, storedV3, tagV3 } from '../fixtures/stored-v3.js';
import { BUILT, startExtension } from './helpers/extension.js';

/** OLDER_EXTENSION=folder takes the build of 0.11.0 from elsewhere. */
const OLDER = path.resolve(import.meta.dirname, '../..', process.env.OLDER_EXTENSION ?? '../scrollcollector-0.11.0/dist/ext');

const PAGES = {
  'https://www.linkedin.com/feed/': fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures/linkedin-feed.html'), 'utf8'),
  'https://x.com/home': fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures/x-feed.html'), 'utf8'),
  'https://harbour-news.example/': `<!doctype html><title>Harbour news</title><main>
    <article><h2><a href="/2026/crane">The crane is back</a></h2><p>After four months of repairs the yellow crane lifts containers again, and the whole town came to watch.</p></article>
    <article><h2><a href="/2026/ferry">A new timetable for the ferry</a></h2><p>From Monday the first boat leaves at half past six, and there is a late one on Fridays for once.</p></article>
  </main>`
};

let folder = '';
test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scrollcollector-upgrade-'));
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** Puts a build where the one before it was: Chrome makes the extension's id, and so its storage, from the folder. @param {string} build */
function install(build) {
  fs.rmSync(path.join(folder, 'extension'), { recursive: true, force: true });
  fs.cpSync(build, path.join(folder, 'extension'), { recursive: true });
}

const start = () => startExtension({ extension: path.join(folder, 'extension'), profile: path.join(folder, 'profile') });

/** Stops the browser without a warning, with everything it has started. Chrome writes its process number into the profile. */
function kill() {
  const number = fs.readlinkSync(path.join(folder, 'profile', 'SingletonLock')).split('-').at(-1);
  process.kill(-Number(number), 'SIGKILL');
}

/** Leaves `stored` behind, with a build of 0.11.0 that can do nothing else. @param {object} stored */
async function leaveBehind(stored) {
  const build = path.join(folder, 'storage-only');
  fs.mkdirSync(build);
  fs.writeFileSync(path.join(build, 'background.js'), '');
  fs.writeFileSync(path.join(build, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'ScrollCollector', version: '0.11.0', permissions: ['storage', 'unlimitedStorage'], host_permissions: ['<all_urls>'], background: { service_worker: 'background.js' } }));
  install(build);
  const older = await start();
  await older.worker.evaluate((values) => chrome.storage.local.set(values), stored);
  await older.stop({ keepProfile: true });
}

/** Starts the installed new build and opens its panel. */
async function startNewer() {
  const newer = await start();
  // Chrome takes a moment to replace the old worker, and a page opened before that would wait for the old one.
  await expect.poll(() => newer.worker.evaluate(() => self.serviceWorker.state)).toBe('activated');
  const panel = await newer.openPanel();
  const upgradeNow = () => panel.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'GET_STATUS' })).status.upgrade);
  await expect.poll(async () => (await upgradeNow()).state, { timeout: 30_000 }).not.toBe('running');
  return { ...newer, panel, upgrade: await upgradeNow() };
}

/** Everything the new build has stored. @param {import('@playwright/test').Page} panel */
const collectionIn = (panel) => panel.evaluate(async () => {
  const answerOf = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const database = await answerOf(indexedDB.open('scrollcollector'));
  const store = (name) => database.transaction(name).objectStore(name);
  // The model reads the posts in the background meanwhile: that is not compared.
  const posts = (await answerOf(store('posts').getAll())).map(({ vector, familiar, ...post }) => post);
  const imported = await answerOf(store('notes').get('imported'));
  database.close();
  return { posts, imported, stored: await chrome.storage.local.get(null) };
});

test('everything from 0.11.0 is there once', async () => {
  if (!fs.existsSync(path.join(OLDER, 'manifest.json'))) {
    const problem = `There is no build of 0.11.0 in ${OLDER}. BUILD.md says how to make it, under "The update from 0.11.0".`;
    if (process.env.CI) throw new Error(problem);
    console.warn(`The update from the real 0.11.0 is NOT tested. ${problem}`);
    test.skip();
  }
  test.slow();
  install(OLDER);
  const older = await start();
  await older.context.route(/^https:/, (route) => {
    const body = PAGES[route.request().url()];
    return route.fulfill(body ? { contentType: 'text/html', body } : { status: 404, body: '' });
  });
  const olderPanel = await older.context.newPage();
  await olderPanel.goto(`${older.root}sidepanel.html`);
  const inStorage = () => olderPanel.evaluate(() => chrome.storage.local.get(null));
  /** The messages its panel sends. */
  const tell = async (type, payload) => expect(await olderPanel.evaluate((message) => chrome.runtime.sendMessage(message), { type, payload })).toMatchObject({ success: true });

  await tell('SITE_ADDED', { domain: 'https://www.harbour-news.example/' });
  for (const address of Object.keys(PAGES)) await (await older.context.newPage()).goto(address);
  // With its model 0.11.0 needs a second or two for every post, and more on a busy computer.
  await expect.poll(async () => (await inStorage()).stack.length, { timeout: 90_000 }).toBe(9);
  const untouched = await inStorage();
  const [ferry, , advertisement] = untouched.stack;

  await tell('FAVORITE_TOGGLED', { itemId: ferry.id, isFavorite: true });
  await tell('ITEM_RETAGGED', { itemId: advertisement.id, newTag: 'Culture' });
  await tell('UPDATE_MATCH_PROMPT', { prompt: 'harbours and ferries' });
  await tell('TAG_ADDED', { tag: 'Sailing', prompt: 'sailing boats and their repair' });
  await tell('TAG_ADDED', { tag: 'Bread', prompt: '' });
  await tell('TAG_COLLECTS_TOGGLED', { tag: 'Bread', collects: false });
  await tell('TAG_TOGGLED', { tag: 'Sports', enabled: false });
  await tell('TAG_PROMPT_UPDATED', { tag: 'Health', prompt: 'sleep, and food for runners' });
  await tell('SITE_TOGGLED', { siteId: 's5', enabled: false });
  await tell('KEYWORD_ADDED', { keyword: 'raffle' });
  await tell('IGNORE_TAG_ADDED', { tag: 'Promotion' });
  await tell('IGNORE_DOMAIN_ADDED', { domain: 'spam.example' });
  await tell('IGNORE_LINK_ADDED', { url: 'https://x.com/somebody' });
  await tell('UPDATE_INTELLIGENCE_SETTINGS', { patch: { gate: { strictness: 'lenient' }, escalation: { provider: 'openai', perDay: 40 }, providers: { openai: { enabled: true, baseUrl: 'http://127.0.0.1:9/v1', model: 'small-model' } } } });
  await tell('TOGGLE_MATCH_PROMPT', { isEnabled: true });
  const changed = await inStorage();
  await older.stop({ keepProfile: true });

  await test.step('test/fixtures/stored-v3.js has the shape of the real data', () => {
    const fieldsOf = (value) => Object.keys(value).sort();
    expect(fieldsOf(untouched)).toEqual(fieldsOf(storedV3()));
    expect(untouched.configuration).toEqual(configurationV3({ sites: [...configurationV3().sites, siteV3('https://www.harbour-news.example/', { id: expect.any(String) })] }));
    for (const item of untouched.stack) {
      expect(fieldsOf(item)).toEqual(fieldsOf(itemV3()));
      expect(fieldsOf(item.decision)).toEqual(fieldsOf(itemV3().decision));
    }
    expect(changed.configuration.trackedTags.slice(-2)).toEqual([tagV3('Sailing', { id: expect.any(String), prompt: 'sailing boats and their repair' }), tagV3('Bread', { id: expect.any(String), collects: false })]);
    expect(changed.stack[2]).toMatchObject(byHand('Culture'));
  });

  install(BUILT);
  const newer = await startNewer();
  expect(newer.upgrade).toEqual({ state: 'done', error: '' });
  const { posts, imported, stored } = await collectionIn(newer.panel);
  const [own, bread] = changed.configuration.trackedTags.slice(-2);

  expect(imported.posts).toBe(9);
  expect(posts.map(({ key }) => key).sort()).toEqual(changed.stack.map(({ postKey }) => postKey).sort());
  expect(posts.map(({ key, url }) => [key, url]).sort()).toEqual(changed.stack.map(({ postKey, sourceUrl }) => [postKey, sourceUrl.replace(/\/$/, '')]).sort());
  expect(posts.filter(({ favourite }) => favourite).map(({ key }) => key)).toEqual([ferry.postKey]);
  expect(posts.filter(({ kept }) => kept)).toMatchObject([{ key: advertisement.postKey, topic: 't21' }]);
  expect(posts.filter(({ ad }) => ad).map(({ author }) => author)).toEqual(['Contoso Cloud', 'Acme Analytics']);
  expect(posts.find(({ author }) => author === 'Dana Whitfield').text).toMatch(/^This is the most practical explanation/);
  expect(posts.find(({ author }) => author === 'Amélie Durand').text).toMatch(/^Dinner at Maison Aubergine/);

  const { prompts, sites, ...settings } = stored.settings;
  expect(prompts).toEqual([
    { id: 'main', name: '', text: 'harbours and ferries', enabled: true, collects: true, colour: 0 },
    { id: own.id, name: 'Sailing', text: 'sailing boats and their repair', enabled: true, collects: true, colour: 1 },
    { id: bread.id, name: 'Bread', text: 'Bread', enabled: true, collects: false, colour: 2 },
    { id: 't1', name: 'Health', text: 'sleep, and food for runners', enabled: true, collects: false, colour: 3 }
  ]);
  expect(sites).toHaveLength(9);
  expect(sites.filter(({ host, enabled }) => !enabled || host === 'harbour-news.example')).toEqual([{ host: 'instagram.com', enabled: false }, { host: 'harbour-news.example', enabled: true }]);
  expect(settings).toMatchObject({
    hasStarted: true, hasNews: true, strictness: 'more', hiddenTopics: ['t17'], ignored: { words: ['raffle'], topics: ['t9'], sites: ['spam.example'], links: ['https://x.com/somebody'] },
    secondOpinion: { cloud: 'openai', perDay: 40, openai: { address: 'http://127.0.0.1:9/v1', model: 'small-model' } }
  });
  // The site the person added is read without another question.
  await expect.poll(() => newer.worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).flatMap(({ matches }) => matches))).toContain('https://harbour-news.example/*');
  // Somebody who has a collection is not asked to begin.
  await expect(newer.panel.getByRole('tab', { name: 'Posts' })).toBeVisible();
  expect(newer.errors).toEqual([]);
  await newer.stop({ keepProfile: true });

  const nextDay = await startNewer();
  expect((await collectionIn(nextDay.panel)).posts).toEqual(posts);
  await nextDay.stop();
});

test('the access of older versions to every website can be given back, and the default sites stay', async () => {
  await leaveBehind(storedV3());
  install(BUILT);
  const { context, worker, panel, openPanel, stop } = await startNewer();
  const mayRead = (from, address) => from.evaluate((origin) => chrome.permissions.contains({ origins: [origin] }), address);
  expect(await mayRead(panel, 'https://bank.example/*')).toBe(true);

  // Chrome loads an extension from a folder again in developer mode only.
  const extensions = await context.newPage();
  await extensions.goto('chrome://extensions');
  await extensions.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  const restarted = context.waitForEvent('serviceworker', (next) => next !== worker);
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await panel.getByRole('button', { name: 'Give back the access to every website' }).click();
  await restarted;

  const reopened = await openPanel();
  expect(await mayRead(reopened, 'https://bank.example/*')).toBe(false);
  for (const origin of DEFAULT_SITES.flatMap(({ pages, images }) => [...pages, ...images])) expect(await mayRead(reopened, origin), origin).toBe(true);
  expect((await collectionIn(reopened)).posts).toHaveLength(storedV3().stack.length);
  await reopened.getByRole('tab', { name: 'Settings' }).click();
  await expect(reopened.getByText('Also reads every other page you open')).toBeVisible();
  await stop();
});

const manyItems = () => Array.from({ length: 2000 }, (_, i) => itemV3({ timestamp: 1798000000000 - i * 60_000, textSnippet: `Post by: Ines Calder (Ferry captain)\n\nNote ${i} from the harbour. ${'The new timetable starts on Monday, and the late boat stays. '.repeat(1 + (i % 25))}` }));

test('2,000 posts are brought over without waiting for the model', async () => {
  test.slow();
  await leaveBehind(storedV3({ stack: manyItems() }));
  install(BUILT);
  const { panel, worker, stop } = await startNewer();
  const { posts, imported } = await collectionIn(panel);
  const milliseconds = imported.at - (await worker.evaluate(() => performance.timeOrigin));
  console.log(`2,000 posts, ${Math.round(milliseconds)} ms after the start of the worker`);
  expect(posts).toHaveLength(2000);
  // A second or two, and some more on a computer that is busy. The model needs minutes to read them.
  expect(milliseconds).toBeLessThan(20_000);
  await stop();
});

test('every post is there once when the browser was killed again and again in the middle', async () => {
  test.slow();
  const stack = manyItems();
  await leaveBehind(storedV3({ stack }));
  install(BUILT);
  for (let milliseconds = 0; milliseconds < 800; milliseconds += 100) {
    const { context } = await start();
    await wait(milliseconds);
    const closed = context.waitForEvent('close');
    kill();
    await closed;
  }
  const { panel, stop } = await startNewer();
  const { posts, stored } = await collectionIn(panel);
  expect(posts.map(({ key }) => key).sort()).toEqual(stack.map(({ postKey }) => postKey).sort());
  expect(stored.stack).toEqual(stack);
  await stop();
});
