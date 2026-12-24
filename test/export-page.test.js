// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { h, render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAXIMUM_RESTORED, MESSAGE } from '../lib/messages.js';
import { ExportPage } from '../panel/pages/ExportPage.jsx';
import { Store } from '../panel/store.js';
import { useStore } from '../panel/ui.jsx';
import { authorToChoose, NO_TOPIC } from '../panel/view.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

/** A collection that holds only 400 posts: a test can go beyond that. */
vi.mock('../lib/collection/limits.js', async (importOriginal) => ({ ...(await importOriginal()), MAXIMUM_COLLECTED: 400 }));

/** Files the page has saved. @type {{ name: string, blob: Blob }[]} */
let saved;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  saved = [];
  /** @type {Blob} */
  let last;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    last = /** @type {Blob} */ (blob);
    return 'blob:saved';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    saved.push({ name: this.download, blob: last });
  });
});
afterEach(() => {
  render(null, document.body);
  vi.restoreAllMocks();
});

/** The page with its store and the worker behind it, as in the browser. */
async function open() {
  const { browser } = createFakeBrowser();
  // Without a pause the collection is tidied when the worker starts, not seconds later in the middle of a test.
  const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined, pause: async () => {} });
  await app.start();
  const listeners = [];
  const panelBrowser = { ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage: (message) => send(app, message) } };
  browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const store = new Store({ browser: panelBrowser, openFile: async (path) => new Response(await readFile(path)) });
  await store.open();
  await store.change({ type: 'set', name: 'hasStarted', value: true });

  const Panel = () => {
    useStore(store);
    return h(ExportPage, { store, isShown: true, show: () => {} });
  };
  render(h(Panel, null), document.body);
  const labelled = (/** @type {string} */ name) => /** @type {HTMLElement} */ ([...document.querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent) === name));
  return {
    app,
    store,
    /** @param {Record<string, string>} posts   texts by key */
    async collect(posts, address = 'https://x.com/home', facts = {}) {
      for (const [key, text] of Object.entries(posts)) {
        await send(app, { type: MESSAGE.POSTS, posts: [{ key, url: `https://x.com/ada/status/${key.slice(2)}`, author: 'Ada Kim', authorUrl: 'https://x.com/ada', text, ad: false, image: '', ...facts }] }, page(address));
        await new Promise((resolve) => setTimeout(resolve, 2)); // the next one is newer
      }
      await store.last;
    },
    words: () => document.body.textContent,
    press: (/** @type {string} */ name) => labelled(name).click(),
    labelled,
    choose: (/** @type {string} */ title) => [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith(title)).querySelector('input').click(),
    choices: () => [...document.querySelectorAll('label')].map(({ textContent }) => textContent),
    /** Saves a file and gives its content. @param {string} button */
    async save(button) {
      const before = saved.length;
      await vi.waitFor(() => expect(labelled(button)).toBeTruthy());
      labelled(button).click();
      await vi.waitFor(() => expect(saved).toHaveLength(before + 1));
      return saved[before].blob.text();
    },
    /** Chooses a file, waits for the end and gives what the page says then. @param {string} content */
    async restore(content) {
      const message = () => document.querySelectorAll('[role=status]')[1].textContent;
      const before = message();
      const input = document.querySelector('input[type=file]');
      Object.defineProperty(input, 'files', { value: [new File([content], 'posts.json')], configurable: true });
      input.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(['', before]).not.toContain(message()), 4000);
      await store.last;
      await vi.waitFor(() => expect(store.posts.filter(({ isRead }) => !isRead)).toEqual([]), 4000);
      return message();
    }
  };
}

/** What a person has of each post, oldest first. @param {Store} store */
const factsOf = (store) => store.posts.map(({ key, site, url, author, authorUrl, text, at, ad, collected, favourite, kept, topic }) => ({ key, site, url, author, authorUrl, text, at, ad, collected, favourite, kept, topic })).sort((a, b) => a.at - b.at);

describe('saving posts', () => {
  it('says what is in both choices, and saves the list exactly as it is shown', async () => {
    const { store, collect, choices, choose, save, words } = await open();
    await store.change({ type: 'add-prompt', prompt: { id: 'robots', name: 'Robots', text: 'robots' } });
    await store.change({ type: 'add-prompt', prompt: { id: 'music', name: '', text: 'music' } });
    await collect({ 'x:1': 'robots', 'x:2': 'robots and music', 'x:3': 'gardens', 'x:4': 'nearly robots', 'x:5': 'music' });
    await vi.waitFor(() => expect(choices()).toEqual(['The 3 posts listed nowNo filter is set on the Posts page.', 'The whole collection (4 posts)With 1 possible match.']));

    store.choose({ prompt: 'robots', words: ' ada ' });
    await vi.waitFor(() => expect(choices()[0]).toBe('The 2 posts listed nowMatching “Robots”, with the words “ada”, strongest match first.'));
    const table = await save('Save 2 posts as CSV');
    expect([...table.matchAll(/"(robots[^"]*)","/g)].map(([, text]) => text)).toEqual(store.view.list.map((i) => store.posts[i].text));
    expect(table).toMatch(/"Robots \d+"/);
    expect(saved[0].name).toMatch(/^scrollcollector-\d{4}-\d\d-\d\d-\d{4}-2-posts\.csv$/);
    await vi.waitFor(() => expect(words()).toContain(`2 posts went to your browser as ${saved[0].name}. Look into its downloads to see that the file is there.`));

    const file = await save('Save 2 posts as HTML');
    expect(file).toContain('Posts matching “Robots”, with the words “ada”, strongest match first.');
    await save('Save 2 posts as JSON');
    await vi.waitFor(() => expect(words()).toContain('This is a part of your 4 posts: for a full backup choose the whole collection.'));

    choose('The whole collection');
    const backup = JSON.parse(await save('Save 4 posts as JSON'));
    expect(backup.posts.map(({ text }) => text)).toEqual(['music', 'nearly robots', 'robots and music', 'robots']);
    expect(backup.posts[1]).toMatchObject({ matches: [], possibleMatches: [{ prompt: 'Robots', by: 'model' }] });
    await vi.waitFor(() => expect(words()).not.toContain('This is a part of'));
  });

  it('names every filter, and posts that prompts or ignore lists hide', async () => {
    const { store, collect, choices } = await open();
    await collect({ 'x:1': 'robots', 'x:2': 'gardens', 'x:3': 'music' });
    await store.command(MESSAGE.SET_FAVOURITE, { rows: [store.posts[0].row], favourite: true });
    await store.change({ type: 'add-prompt', prompt: { id: 'robots', text: 'robots' } });
    await store.change({ type: 'ignore', list: 'words', value: 'music' });
    await store.last;
    store.choose({ favourites: true, site: 'x.com', author: authorToChoose(store.study, 'https://x.com/ada'), topic: NO_TOPIC });
    await vi.waitFor(() => expect(choices()).toEqual([
      expect.stringMatching(/^The \d posts? listed nowMarked as favourites, without a topic, from X, by Ada Kim\.$/),
      'The whole collection (3 posts)With 1 post that no longer matches your prompts, 1 post hidden by an ignore list.'
    ]));
    await store.command(MESSAGE.REMOVE_POSTS, { rows: store.posts.map(({ row }) => row) });
    await store.last;
    await vi.waitFor(() => expect(choices()[0]).toMatch(/^The 0 posts listed now.* by Ada Kim\.$/));
  });

  it('is not possible while there are no posts', async () => {
    const { labelled } = await open();
    expect(labelled('Save 0 posts as JSON')).toHaveProperty('disabled', true);
  });
});

describe('restoring posts', () => {
  it('after everything was erased gives the same posts, favourites, kept marks and topics', async () => {
    const { store, collect, save, restore } = await open();
    await collect({ 'x:1': 'robots, "quoted"\nand =1+1 \u{1f600}', 'x:2': 'gardens </script>', 'x:3': 'مرحبا music', 'x:4': 'trains' });
    const rows = new Map(store.posts.map(({ key, row }) => [key, row]));
    await store.command(MESSAGE.SET_FAVOURITE, { rows: [rows.get('x:1')], favourite: true });
    await store.command(MESSAGE.SET_KEPT, { rows: [rows.get('x:2')], kept: true });
    await store.command(MESSAGE.SET_TOPIC, { rows: [rows.get('x:3')], topic: 't4' });
    await store.last;
    const before = factsOf(store);
    expect(before.map(({ favourite, kept, topic }) => [favourite, kept, topic])).toEqual([[true, false, null], [false, true, null], [false, false, 't4'], [false, false, null]]);
    const backup = await save('Save 4 posts as JSON');

    await store.command(MESSAGE.ERASE_EVERYTHING);
    await store.last;
    expect(store.posts).toEqual([]);
    expect(await restore(backup)).toBe('Added 4 posts, 0 were already there.');
    expect(factsOf(store)).toEqual(before);
  });

  it('adds nothing twice and takes nothing away', async () => {
    const { store, collect, save, restore } = await open();
    await collect({ 'x:1': 'robots', 'x:2': 'gardens' });
    const backup = await save('Save 2 posts as JSON');
    await store.command(MESSAGE.REMOVE_POSTS, { rows: [store.posts.find(({ key }) => key === 'x:1').row] });
    await store.command(MESSAGE.SET_FAVOURITE, { rows: store.posts.map(({ row }) => row), favourite: true });
    await collect({ 'x:3': 'music' });
    expect(await restore(backup)).toBe('Added 1 post, 1 was already there.');
    expect(factsOf(store).map(({ key, favourite }) => [key, favourite])).toEqual([['x:1', false], ['x:2', true], ['x:3', false]]);
  });

  it('leaves a possible match what it is, and says how many entries were no posts', async () => {
    const { store, collect, save, restore } = await open();
    await store.change({ type: 'add-prompt', prompt: { id: 'robots', text: 'robots' } });
    await collect({ 'x:1': 'robots', 'x:2': 'nearly robots' });
    const before = factsOf(store);
    expect(before.map(({ collected }) => collected)).toEqual([true, false]);
    const file = JSON.parse(await save('Save 2 posts as JSON'));
    await store.command(MESSAGE.ERASE_EVERYTHING);
    await store.last;
    file.posts.push({ ...file.posts[0], site: 'not a site' }, { ...file.posts[0], key: '' });
    expect(await restore(JSON.stringify(file))).toBe('Added 2 posts, 0 were already there. 2 entries in the file could not be read.');
    expect(factsOf(store)).toEqual(before);
    expect(store.view.possible).toHaveLength(1);
  });

  it('of a file that is damaged, or from somewhere else, says so and changes nothing', async () => {
    const { store, collect, save, restore } = await open();
    await collect({ 'x:1': 'robots' });
    const backup = await save('Save 1 post as JSON');
    expect(await restore(backup.slice(0, -20))).toMatch(/^This file is damaged, or it is not a JSON file from ScrollCollector\. Nothing was changed\./);
    expect(await restore(backup.replace('"version":1', '"version":2'))).toMatch(/^This file was saved by a newer version of ScrollCollector\. Nothing was changed\./);
    expect(store.posts).toHaveLength(1);
  });

  it('offers the prompts of the file and adds only the ones the person takes', async () => {
    const { store, collect, save, restore, words, press, labelled } = await open();
    await store.change({ type: 'add-prompt', prompt: { id: 'robots', name: 'Robots', text: 'robots' } });
    await store.change({ type: 'add-prompt', prompt: { id: 'music', text: 'music', collects: false } });
    await store.change({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' } });
    await store.change({ type: 'edit-prompt', id: 'trains', enabled: false });
    await collect({ 'x:1': 'robots' });
    const backup = await save('Save 1 post as JSON');
    await store.change({ type: 'remove-prompt', id: 'music' });
    await store.change({ type: 'remove-prompt', id: 'trains' });

    await restore(backup);
    expect(words()).toContain('The file also has 2 prompts that you do not have here:');
    expect(store.settings.prompts.map(({ text }) => text)).toEqual(['robots']);
    press('Add: trains');
    await vi.waitFor(() => expect(labelled('Added: trains')).toBeTruthy());
    await vi.waitFor(() => expect(store.settings.prompts.at(-1)).toMatchObject({ text: 'trains', enabled: false, collects: true, colour: 2 }));
    press('Add: music');
    await vi.waitFor(() => expect(store.settings.prompts.at(-1)).toMatchObject({ text: 'music', enabled: true, collects: false, colour: 1 }));
    expect(store.settings.prompts).toHaveLength(3);
  });

  it('of version 0.11 says what is not in it, until another file is chosen', async () => {
    const { store, collect, save, restore, words } = await open();
    await collect({ 'x:1': 'robots', 'x:3': 'music' });
    const ours = await save('Save 2 posts as JSON');
    const theirs = JSON.stringify({ schema: 'scrollcollector.export/v2', prompt: '', items: [{ id: 'a', postKey: 'x:2', timestamp: 5, sourcePlatform: 'x.com', sourceUrl: 'https://x.com/ada/status/2', authorName: 'Ada Kim', textSnippet: 'gardens', tags: [] }] });
    const lacks = 'It has the posts that were listed when it was saved, not those a prompt or an ignore list was hiding.';
    expect(await restore(theirs)).toMatch(/^Added 1 post,/);
    expect(words()).toContain(lacks);
    expect(await restore('no file of ours')).toMatch(/^This file is damaged/);
    expect(words()).not.toContain(lacks);
    expect(await restore(theirs)).toBe('Added 0 posts, 1 was already there.');
    expect(words()).toContain(lacks);
    expect(await restore(ours)).toBe('Added 0 posts, 2 were already there.');
    expect(words()).not.toContain(lacks);
    expect(store.posts).toHaveLength(3);
  });

  it('of a large file goes in parts; when one fails it says how far it came, and the same file adds the rest', async () => {
    const { store, collect, save, restore, words } = await open();
    await collect({ 'x:1': 'robots' });
    const file = JSON.parse(await save('Save 1 post as JSON'));
    const [post] = file.posts;
    file.posts = Array.from({ length: MAXIMUM_RESTORED * 2 + 50 }, (_, i) => ({ ...post, key: `x:${i + 1}`, text: `robots ${i + 1}`, at: post.at + i }));
    const { ask } = store;
    let calls = 0;
    store.ask = (type, fields) => (type === MESSAGE.RESTORE_POSTS && ++calls === 2 ? Promise.resolve({ ok: false, error: 'The extension did not answer.' }) : ask.call(store, type, fields));
    expect(await restore(JSON.stringify(file))).toBe('The extension did not answer. 200 of 450 posts were restored. Choose the same file again to restore the others.');
    await vi.waitFor(() => expect(store.posts).toHaveLength(MAXIMUM_RESTORED));
    expect(words()).not.toContain('will be deleted');
    expect(await restore(JSON.stringify(file))).toBe('Added 250 posts, 200 were already there.');
    await vi.waitFor(() => expect(store.posts).toHaveLength(450));
    expect(words()).toContain('You now have 450 posts, and there is room for 400. The others will be deleted within a day. The collection is full: posts that no prompt matches any more go first');
  });
});
