// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MESSAGE, UNDO_SECONDS } from '../lib/messages.js';
import { defaultSettings } from '../lib/settings/settings.js';
import { promptColour } from '../panel/format.js';
import { PostsPage } from '../panel/pages/PostsPage.jsx';
import { removePosts } from '../panel/posts/actions.js';
import { Card } from '../panel/posts/Card.jsx';
import { whyEmpty } from '../panel/posts/Empty.jsx';
import { factsOf } from '../panel/posts/facts.js';
import { headlineOf } from '../panel/posts/headline.js';
import { itemsOf } from '../panel/posts/items.js';
import { Lines } from '../panel/posts/lines.js';
import { Store } from '../panel/store.js';
import { Notices, useStore } from '../panel/ui.jsx';
import { arrange, NO_CHOICES, study } from '../panel/view.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const openFile = async (path) => new Response(await readFile(path));
afterEach(() => { vi.useRealTimers(); });

describe('what stands in the list', () => {
  const posts = (...entries) => entries.map((entry, i) => ({ row: 100 - i, at: Date.parse('2026-12-24T12:00'), text: '', favourite: false, kept: false, ...entry }));
  const viewOf = (lists) => ({ list: [], possible: [], earlier: [], ...lists });
  const names = (items) => items.map((item) => (item.kind === 'post' ? item.post.text : item.kind === 'day' ? new Date(item.at).getDate() : item.key));

  it('has a heading over the posts of every day', () => {
    const entries = posts({ text: 'a', at: Date.parse('2026-12-24T00:00') }, { text: 'b', at: Date.parse('2026-12-23T23:59') }, { text: 'c', at: Date.parse('2026-12-23T08:00') }, { text: 'd', at: Date.parse('2026-12-20T08:00') });
    const view = viewOf({ list: [0, 1, 2, 3] });
    expect(names(itemsOf(entries, view, { byDay: true, opened: new Set() }))).toEqual([24, 'a', 23, 'b', 'c', 20, 'd', 'remove list']);
    expect(names(itemsOf(entries, view, { byDay: false, opened: new Set() }))).toEqual(['a', 'b', 'c', 'd', 'remove list']);
  });

  it('names what is below, and shows it when it is opened', () => {
    const entries = posts({ text: 'a' }, { text: 'b' }, { text: 'c' });
    const view = viewOf({ list: [0], possible: [1], earlier: [2] });
    expect(names(itemsOf(entries, view, { byDay: false, opened: new Set() }))).toEqual(['a', 'remove list', 'possible', 'earlier']);
    expect(names(itemsOf(entries, view, { byDay: false, opened: new Set(['possible']) }))).toEqual(['a', 'remove list', 'possible', 'b', 'remove possible', 'earlier']);
  });

  it('offers to remove what is listed and nothing else', () => {
    const entries = posts({}, { favourite: true }, { kept: true }, {}, {});
    const removable = (list) => itemsOf(entries, viewOf({ list, earlier: [4] }), { byDay: true, opened: new Set() }).find(({ kind }) => kind === 'remove');
    expect(removable([0, 1, 2, 3])).toMatchObject({ rows: [100, 97], favourites: 1, kept: 1 });
    expect(removable([1, 2])).toBe(undefined);
    expect(removable([])).toBe(undefined);
  });
});

describe('the place of every card in a long list', () => {
  const cards = (count, room = 45) => Array.from({ length: count }, (_, i) => ({ kind: 'post', key: i + 1, room }));
  const day = { kind: 'day', key: 'day' };

  it('is in one to four columns, each at least 300 px wide', () => {
    expect([360, 611, 612, 923, 924, 1236, 3000].map((width) => new Lines(cards(1), width).columns)).toEqual([1, 1, 2, 2, 3, 4, 4]);
    // A heading has a line of its own.
    expect(new Lines([day, ...cards(3), { ...day, key: 'other day' }, ...cards(1)], 700).starts).toEqual([0, 1, 3, 4, 5, 6]);
  });

  it('is estimated from the length of its text, up to the four lines a closed card shows', () => {
    const heights = [0, 45, 90, 180, 500].map((room) => new Lines(cards(1, room), 360).offsets[1]);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(new Set(heights).size).toBe(4);
    expect(heights[4]).toBe(heights[3]);
  });

  it('follows what was measured: only what is below a card moves', () => {
    const lines = new Lines(cards(10), 360);
    const before = [...lines.offsets];
    lines.measure(3, 5, [200, 90]);
    const after = [...lines.offsets];
    expect(after.slice(0, 4)).toEqual(before.slice(0, 4));
    expect([after[4] - after[3], after[5] - after[4]]).toEqual([200, 90]);
    expect(after.slice(5).map((offset, i) => offset - before[5 + i])).toEqual(Array(6).fill(after[5] - before[5]));

    // The heights are still known when a post arrives above them.
    const next = new Lines([{ kind: 'post', key: 99, room: 45 }, ...cards(10)], 360, lines.heights);
    expect(next.offsets[5] - next.offsets[4]).toBe(200);
    // Every other card is as high as the measured ones, not as was guessed.
    expect(next.learn()).toBe(true);
    expect(next.offsets[1]).toBe(145);
    expect(new Lines(cards(2), 360).learn()).toBe(false);
  });

  it('is found from anywhere', () => {
    const lines = new Lines([day, ...cards(3), { ...day, key: 'other day' }, ...cards(5).map((card) => ({ ...card, key: card.key + 10 }))], 700);
    const placeOf = (key) => lines.offsetOf(lines.indexOf(key));
    expect(lines.items[lines.postNear(0)].key).toBe(1);
    expect(lines.items[lines.postNear(placeOf(3) - 1)].key).toBe(3);
    expect(lines.items[lines.postNear(placeOf(3) + 1)].key).toBe(11);
    expect(lines.items[lines.postNear(1e9)].key).toBe(15);

    // Down stays in its column where it can, and passes over headings.
    const below = (key) => lines.items[lines.beyond(lines.indexOf(key), 1)]?.key;
    const above = (key) => lines.items[lines.beyond(lines.indexOf(key), -1)]?.key;
    expect([below(1), below(2), below(3), below(12), below(14), below(15)]).toEqual([3, 3, 11, 14, 15, undefined]);
    expect([above(15), above(14), above(12), above(3), above(1)]).toEqual([13, 12, 3, 1, undefined]);
  });
});

describe('a headline', () => {
  it('is a short first paragraph with another one after it, not the beginning of a sentence', () => {
    expect(headlineOf('The old ferry is back\n\nAfter eleven years in a dry dock she sails again.')).toBe('The old ferry is back');
    expect(headlineOf('The old ferry is back\n \nAfter eleven years.\n\nOn Sunday.')).toBe('The old ferry is back');
    expect(headlineOf('After eleven years in a dry dock she sails again. The first trip is on Sunday.')).toBe('');
    expect(headlineOf('After eleven years\nin a dry dock\nshe sails again')).toBe('');
    expect(headlineOf('')).toBe('');
    expect([120, 121].map((length) => headlineOf(`${'x'.repeat(length)}\n\nMore.`).length)).toEqual([120, 0]);
  });
});

describe('what the page says', () => {
  let engine;
  beforeAll(async () => {
    engine = await createFakeEngine().load();
  });

  /** What the panel knows. @param {object[]} posts newest last @param {object[]} prompts @param {object} [more] choices, status, settings */
  async function panelOf(posts, prompts, { choices, status = {}, ignored = {}, ...more } = {}) {
    const table = await VectorTable.create(openFile);
    const settings = { ...defaultSettings(), prompts: prompts.map((prompt, colour) => ({ id: prompt.text, name: '', enabled: true, collects: true, colour, ...prompt })), ...more };
    Object.assign(settings.ignored, ignored);
    const stored = posts.map((post, i) => {
      if (post.isRead !== false) table.set(i, engine.readPost(post.text).vector);
      return { row: i + 1, at: i, site: 'x.com', url: '', author: '', authorUrl: '', ad: false, collected: true, favourite: false, kept: false, topic: null, isRead: true, familiar: true, answers: {}, ...post };
    });
    const read = settings.prompts.map((prompt) => ({ ...prompt, fingerprint: fingerprint(prompt.text), ...engine.readPrompt(prompt.text) }));
    const studied = study({ posts: stored, table, prompts: read, knowsPrompts: true, settings, rules: compileIgnoreRules(settings.ignored) });
    const chosen = { ...NO_CHOICES, ...choices };
    return { posts: stored, study: studied, settings, choices: chosen, status: { unread: 0, upgrade: { state: 'none' }, model: { state: 'ready' }, ...status }, view: arrange(studied, chosen) };
  }

  /** The first post on its card. */
  async function cardOf(post, prompts, { group = 'list', ...more } = {}) {
    const panel = await panelOf([post], prompts, more);
    const { possible, matches, why } = factsOf(panel, { post: panel.posts[0], position: 0, group });
    return { possible: possible.map(({ name }) => name), matches: matches.map(({ name, isChosen }) => (isChosen ? `${name}!` : name)), why };
  }

  it('on a card is why the post is here', async () => {
    const robots = { text: 'robots' };
    const gardens = { text: 'gardens' };
    expect(await cardOf({ text: 'music' }, [])).toEqual({ possible: [], matches: [], why: 'Every post is collected' });
    expect(await cardOf({ text: 'robots' }, [robots, gardens])).toEqual({ possible: [], matches: ['robots'], why: '' });
    expect(await cardOf({ text: 'music', favourite: true }, [robots])).toMatchObject({ matches: [], why: 'Here as a favourite' });
    expect(await cardOf({ text: 'music', kept: true }, [robots])).toMatchObject({ matches: [], why: 'Kept by you' });
    expect(await cardOf({ text: 'music', isRead: false }, [robots])).toMatchObject({ matches: [], why: 'Not compared with your prompts yet' });
    expect(await cardOf({ text: 'music' }, [robots], { group: 'earlier' })).toMatchObject({ matches: [], why: 'Collected earlier, no match now' });
    expect(await cardOf({ text: 'nearly robots', collected: false }, [robots], { group: 'possible' })).toEqual({ possible: ['robots'], matches: [], why: '' });
    // A prompt that only sorts does not explain why a post was collected.
    expect(await cardOf({ text: 'robots' }, [{ ...robots, collects: false }])).toMatchObject({ matches: ['robots'], why: 'Every post is collected' });
    const answers = { [fingerprint('robots')]: { probability: 0.9, by: 'browser', at: 1 } };
    expect(await cardOf({ text: 'music', answers }, [robots])).toMatchObject({ matches: ['robots'], why: 'Said by Chrome\'s model' });
    expect(await cardOf({ text: 'gardens', answers }, [robots, gardens])).toMatchObject({ matches: ['robots', 'gardens'], why: '' });
  });

  it('on a card are the prompts in the order of the person, the chosen one first', async () => {
    const prompts = [{ text: 'robots' }, { text: 'gardens' }, { text: 'trains' }, { text: 'robots at work', name: 'Factories' }];
    const post = { text: 'robots in gardens' };
    expect((await cardOf(post, prompts)).matches).toEqual(['robots', 'gardens', 'Factories']);
    expect((await cardOf(post, prompts, { choices: { prompt: 'robots at work' } })).matches).toEqual(['Factories!', 'robots', 'gardens']);
  });

  it('on a card has the colour that belongs to the prompt, wherever that stands in the list', async () => {
    const panel = await panelOf([{ text: 'robots in gardens' }], [{ text: 'robots', colour: 4 }, { text: 'gardens', colour: 1 }]);
    const { matches } = factsOf(panel, { post: panel.posts[0], position: 0, group: 'list' });
    expect(matches.map(({ colour }) => colour)).toEqual([promptColour(4), promptColour(1)]);
  });

  it('instead of an empty list is why it is empty, and what to do', async () => {
    const robots = { text: 'robots' };
    const why = async (posts, prompts, more) => {
      const { title, text, way } = whyEmpty(await panelOf(posts, prompts, more));
      return `${title} | ${text}${way ? ` | ${way.label}` : ''}`;
    };
    expect(await why([], [])).toBe('Nothing collected yet | Open LinkedIn, X, Facebook or 5 other sites and scroll. Every post you see appears here, unless a prompt says what you are looking for. | Write a prompt');
    expect(await why([], [robots])).toMatch(/^Nothing collected yet \| .*Posts that match your prompts appear here\.$/);
    expect(await why([], [], { sites: [] })).toBe('No site is switched on | Choose where posts are collected. | Choose sites');
    expect(await why([], [], { sites: [], everySite: true })).toMatch(/Open any website and scroll/);
    // Nobody is told to scroll while that collects nothing.
    expect(await why([], [], { status: { upgrade: { state: 'running' } } })).toBe('Your posts are on their way | They are being brought over from the last version.');
    expect(await why([], [], { status: { upgrade: { state: 'failed' } } })).toBe('Your posts are not here yet | They could not be brought over from the last version.');
    expect(await why([], [robots], { paused: true })).toBe('Nothing collected yet | Nothing is read while it is paused.');
    expect(await why([], [robots], { status: { model: { state: 'failed' } } })).toBe('Nothing collected yet | Your prompts need the model on this computer, and it could not be started.');
    expect(await why([], [], { status: { model: { state: 'failed' } } })).toMatch(/Every post you see appears here/);
    expect(await why([], [], { status: { storeError: 'The last posts could not be stored.' } })).toBe('Nothing collected yet | New posts cannot be stored at the moment.');

    const posts = [{ text: 'gardens' }, { text: 'nearly robots', collected: false }];
    expect(await why(posts, [robots])).toBe('No sure match yet | There are possible matches below.');
    expect(await why(posts.slice(0, 1), [robots])).toBe('No match yet | Posts that match your prompts appear here while you scroll.');
    expect(await why(posts, [robots], { choices: { prompt: 'robots' } })).toBe('No sure match for “robots” yet | There are possible matches below.');
    expect(await why(posts.slice(0, 1), [robots], { choices: { prompt: 'robots' } })).toBe('No match for “robots” yet | Posts that match appear here while you scroll.');
    expect(await why(posts.slice(0, 1), [{ ...robots, collects: false }], { choices: { prompt: 'robots' } })).toMatch(/only sorts/);
    expect(await why(posts.slice(0, 1), [robots], { paused: true })).toBe('No match yet | Nothing is collected at the moment.');
    expect(await why(posts.slice(0, 1), [robots], { paused: true, choices: { prompt: 'robots' } })).toBe('No match for “robots” yet | Nothing is collected at the moment.');
    expect(await why(posts, [robots], { choices: { prompt: 'robots' }, status: { unread: 2 } })).toMatch(/^Still reading \| 2 posts have not been compared with “robots” yet/);

    expect(await why(posts, [], { choices: { words: ' submarine  ' } })).toBe('Nothing found for “submarine” | A post has to contain all of these words, in any order. | Clear filters');
    expect(await why(posts, [], { choices: { favourites: true } })).toBe('No post fits these filters |  | Clear filters');
    const [post] = posts;
    expect(await why([post, post], [], { ignored: { sites: ['x.com'] } })).toBe('2 posts are hidden | Your ignore lists hide them. | See the ignore lists');
    expect(await why([post], [], { ignored: { sites: ['x.com'] } })).toBe('1 post is hidden | Your ignore lists hide it. | See the ignore lists');
    expect(await why(posts, [], { ignored: { sites: ['x.com'] }, choices: { words: 'gardens' } })).toBe('Nothing found for “gardens” | Your ignore lists hide 1 post that would fit. | Clear filters');
  });
});

it('says what it is doing while posts go or come back, when that takes longer than a moment', async () => {
  vi.useFakeTimers();
  const said = [];
  let answer;
  const store = {
    last: Promise.resolve(),
    command: (type, fields) => new Promise((resolve) => {
      said.push([type, fields]);
      answer = resolve;
    }),
    notify: (text, action, seconds) => {
      said.push([text, seconds]);
      store.run = action?.run;
      return said.length;
    },
    dismiss: (id) => said.push(['dismissed', said[id - 1][0]])
  };
  const here = { say: (text) => said.push(['said', text]), goTo: (rows) => said.push(['went to', rows]) };
  const all = Array.from({ length: 6588 }, (_, i) => 9000 - i);

  const removing = removePosts(store, here, all);
  await vi.advanceTimersByTimeAsync(300);
  expect(said.splice(0)).toEqual([[MESSAGE.REMOVE_POSTS, { rows: all }]]);
  await vi.advanceTimersByTimeAsync(300);
  expect(said).toEqual([['Removing 6,588 posts…', Infinity]]);
  answer({ ok: true, undo: 7, removed: 6587 });
  await removing;
  expect(said.splice(0).slice(1)).toEqual([['dismissed', 'Removing 6,588 posts…'], ['Removed 6,587 posts.', UNDO_SECONDS]]);

  const bringing = store.run();
  await vi.advanceTimersByTimeAsync(600);
  expect(said).toEqual([[MESSAGE.UNDO, { undo: 7 }], ['Bringing back 6,587 posts…', Infinity]]);
  answer({ ok: true });
  await bringing;
  expect(said.splice(0).slice(2)).toEqual([['dismissed', 'Bringing back 6,587 posts…'], ['said', '6,587 posts are back.'], ['went to', all]]);

  // Another window was faster: there is nothing to say, and nothing to take back.
  const second = removePosts(store, here, [1]);
  answer({ ok: true, undo: 8, removed: 0 });
  await second;
  expect(said).toEqual([[MESSAGE.REMOVE_POSTS, { rows: [1] }]]);
});

describe('the page', () => {
  // What a browser does and happy-dom does not: a layer opens in front and gives the focus to what asks for it.
  HTMLElement.prototype.showPopover = function showPopover() {
    /** @type {HTMLElement|null} */ (this.querySelector('[autofocus]'))?.focus();
  };

  const FEED = page('https://x.com/home');
  let root;
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    root = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    render(null, root);
    root.remove();
  });

  /** The page and its messages, with the real worker behind them. */
  async function open() {
    const { browser } = createFakeBrowser();
    const app = createApp({ browser, loadEngine: createFakeEngine().load, LanguageModel: undefined });
    await app.start();
    const listeners = [];
    const panelBrowser = { ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage: (message) => send(app, message) } };
    browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
    const store = new Store({ browser: panelBrowser, openFile });
    await store.open();
    await store.change({ type: 'set', name: 'hasStarted', value: true });
    const show = vi.fn();
    const Panel = () => {
      useStore(store);
      return <><PostsPage store={store} isShown show={show} /><Notices store={store} /></>;
    };
    await act(() => render(<Panel />, root));
    const offer = (...posts) => act(async () => {
      await send(app, { type: MESSAGE.POSTS, posts: posts.map((post) => ({ key: `x:${post.text}`, url: '', author: '', authorUrl: '', ad: false, image: '', ...post })) }, FEED);
      await store.last;
    });
    return { app, store, offer, show };
  }

  const listed = () => [...document.querySelectorAll('.card .text')].map(({ textContent }) => textContent);
  const messages = () => [...document.querySelectorAll('.notice > span')].map(({ textContent }) => textContent);
  const card = (text) => [...document.querySelectorAll('.card')].find((element) => element.querySelector('.text').textContent === text);
  const nameOf = (element) => element.getAttribute('aria-label') ?? element.textContent;
  /** @param {string} name the beginning of it is enough */
  const button = (name, within = document) => [...within.querySelectorAll('button')].find((element) => nameOf(element).startsWith(name));
  const click = (name, within) => act(() => button(name, within).click());
  const until = (check) => vi.waitFor(check, { interval: 5 });
  /** @param {string} key @param {Element} element @param {object} [more] */
  const press = (key, element, more) => act(() => { element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more })); });
  /** Into the text box that has the focus. @param {string} text */
  const type = (text) => act(() => {
    document.activeElement.value = text;
    document.activeElement.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  /** What only screen readers are told. */
  const spoken = () => [...document.querySelectorAll('.visually-hidden[role="status"]')].at(-1).textContent;

  it('says what was removed, takes it back, and does not collect it again when its page shows it again', async () => {
    const { offer } = await open();
    await offer({ text: 'robots', author: 'Ada Kim' }, { text: 'gardens', author: 'Mei Tanaka' });
    expect(listed().sort()).toEqual(['gardens', 'robots']);
    await click('Remove', card('robots'));
    await until(() => expect(messages()).toEqual(['Removed the post by Ada Kim.']));
    await offer({ text: 'robots', author: 'Ada Kim' });
    expect(listed()).toEqual(['gardens']);
    await click('Undo');
    await until(() => expect(listed().sort()).toEqual(['gardens', 'robots']));
  });

  it('offers Undo again when it did not work, and not when it is too late', async ({ onTestFinished }) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const { app, store, offer } = await open();
    await offer({ text: 'robots' });
    await click('Remove', card('robots'));
    await until(() => expect(messages()).toEqual(['Removed the post.']));
    vi.spyOn(app.collection, 'restore').mockRejectedValueOnce(new Error('disk full'));
    await click('Undo');
    await until(() => expect(messages()).toEqual(['Something went wrong. Please try again.']));
    expect(listed()).toEqual([]);
    await click('Undo');
    await until(() => expect(listed()).toEqual(['robots']));
    expect([messages(), logged.mock.calls.length]).toEqual([[], 1]);

    await click('Remove', card('robots'));
    await until(() => expect(messages()).toEqual(['Removed the post.']));
    vi.spyOn(store, 'ask').mockResolvedValueOnce({ ok: false, error: 'It is too late to undo this.' });
    await click('Undo');
    await until(() => expect(messages()).toEqual(['It is too late to undo this.']));
    expect(button('Undo')).toBe(undefined);
  });

  it('removes with Delete only, one post however long it is held, and says nothing when another window was faster', async () => {
    const { app, offer } = await open();
    await offer({ text: 'robots' }, { text: 'gardens' }, { text: 'music' }, { text: 'trains' });
    await press('Backspace', card('robots'));
    await press('Delete', card('robots'), { repeat: true });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect([listed().length, messages()]).toEqual([4, []]);
    const [robots] = [card('robots')];
    await press('Delete', robots);
    await press('Delete', robots); // before the panel knows that it is gone
    await until(() => expect(listed()).toHaveLength(3));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(messages()).toEqual(['Removed the post.']);

    await click('Remove these 3 posts');
    const { rows } = { rows: [...document.querySelectorAll('.card .text')].slice(0, 2).map(({ id }) => Number(id.replace('text-', ''))) };
    await act(() => send(app, { type: MESSAGE.REMOVE_POSTS, rows }));
    await click('Remove', document.querySelector('dialog'));
    await until(() => expect(messages().at(-1)).toBe('Removed 1 post.'));
    expect(listed()).toEqual([]);
  });

  it('says before removing the posts under a prompt how many of them other prompts list too', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'robots', text: 'robots' } }));
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'music', text: 'music' } }));
    await offer({ text: 'robots' }, { text: 'robots and music' }, { text: 'robots with music' }, { text: 'music and more' }, { text: 'nearly robots, but music' });
    await until(() => expect(listed()).toHaveLength(5));
    const question = async (title) => {
      await click(title);
      const text = document.querySelector('dialog p').textContent;
      await act(() => document.querySelector('dialog').close());
      return text;
    };
    // Whatever is listed goes: that is the whole collection here.
    expect(await question('Remove these 5 posts')).toBe('Only the posts listed here are removed. You can undo it for 10 seconds.');
    await click('robots');
    await until(() => expect(button('Remove these 3 posts')).toBeTruthy());
    expect(await question('Remove these 3 posts')).toBe('2 of them are also listed under other prompts, and go there too. You can undo it for 10 seconds.');
    await click('music');
    await until(() => expect(button('Remove these 4 posts')).toBeTruthy());
    expect(await question('Remove these 4 posts')).toBe('2 of them are also listed under other prompts, and go there too. You can undo it for 10 seconds.');
    // "Them" are the posts of the title, not the favourites.
    await click('Favourite', card('robots and music'));
    await until(() => expect(button('Remove these 3 posts')).toBeTruthy());
    expect(await question('Remove these 3 posts')).toBe('1 of them is also listed under another prompt, and goes there too. 1 favourite stays. You can undo it for 10 seconds.');
    await click('Favourite', card('robots with music'));
    await until(() => expect(button('Remove these 2 posts')).toBeTruthy());
    expect(await question('Remove these 2 posts')).toBe('2 favourites stay. You can undo it for 10 seconds.');
  });

  it('says which prompt only sorts, among the filters and on a card', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'sorts', text: 'robots', collects: false } }));
    await offer({ text: 'robots' });
    await until(() => expect(document.querySelector('.pill .only-sorts')).toBeTruthy());
    expect(card('robots').querySelector('.chip').textContent).toMatch(/^robots.*only sorts$/);
    await act(() => store.change({ type: 'edit-prompt', id: 'sorts', collects: true }));
    await until(() => expect(document.querySelector('.only-sorts')).toBe(null));
  });

  it('keeps a question open while posts arrive, and removes only those it named', async () => {
    const { offer } = await open();
    await offer({ text: 'robots' }, { text: 'gardens' });
    await click('Remove these 2 posts');
    await offer({ text: 'music' });
    const question = document.querySelector('dialog');
    expect(question.textContent).toContain('Remove these 2 posts?');
    await click('Remove', question);
    await until(() => expect(listed()).toEqual(['music']));
  });

  it('says on an open card that a long post is not kept completely', async () => {
    const { store, offer } = await open();
    await offer({ text: 'robots' }, { key: 'x:long', text: `gardens ${'and more '.repeat(600)}` });
    for (const [position, isWhole] of [[0, true], [1, false]]) {
      const item = { kind: 'post', key: 1, post: store.posts[position], position, group: 'list', number: 1, of: 1 };
      await act(() => render(<Card store={store} item={item} facts={factsOf(store, item)} time="now" isOpen isStop onToggle={() => {}} />, root));
      expect(document.querySelector('.text-box').textContent.includes('Only the first 4,000 characters of a post are kept.')).toBe(!isWhole);
    }
  });

  it('shows a headline strongly, and the same words as before', async () => {
    const { store, offer } = await open();
    const text = 'robots are here\n\nThey came by train.\n\nMore tomorrow.';
    await offer({ text }, { text: 'gardens and music' });
    expect(listed().sort()).toEqual(['gardens and music', 'robots are here\nThey came by train.\nMore tomorrow.']);
    expect([...document.querySelectorAll('.text .headline')].map(({ textContent }) => textContent)).toEqual(['robots are here']);
    const item = { kind: 'post', key: 1, post: store.posts[0], position: 0, group: 'list', number: 1, of: 1 };
    await act(() => render(<Card store={store} item={item} facts={factsOf(store, item)} time="now" isOpen isStop onToggle={() => {}} />, root));
    expect(listed()).toEqual([text]);
  });

  it('names six prompts on a closed card and counts the others, and all of them on an open one', async () => {
    const { store, offer } = await open();
    for (let i = 1; i <= 9; i++) await act(() => store.change({ type: 'add-prompt', prompt: { id: `p${i}`, text: `robots ${i}` } }));
    await offer({ text: 'robots' });
    const names = () => [...card('robots').querySelectorAll('.chip-name')].map(({ textContent }) => textContent);
    await until(() => expect(names()).toHaveLength(6));
    expect(names()[5]).toBe('robots 6');
    expect(nameOf(card('robots').querySelector('.more-chips'))).toBe('3 more prompts');
    await press('Enter', card('robots'));
    expect(names()).toHaveLength(9);
    expect(card('robots').querySelector('.more-chips')).toBe(null);
    expect(spoken()).toBe('Shown in full.');

    await act(() => store.change({ type: 'remove-prompt', id: 'p1' }));
    await act(() => store.change({ type: 'remove-prompt', id: 'p2' }));
    await press('Enter', card('robots'));
    expect(nameOf(card('robots').querySelector('.more-chips'))).toBe('1 more prompt');
  });

  it('has no button to remove posts when only favourites are listed', async () => {
    const { offer } = await open();
    await offer({ text: 'robots' }, { text: 'gardens' });
    expect(button('Remove these 2 posts')).toBeTruthy();
    await click('Favourite', card('robots'));
    await until(() => expect(button('Remove this post')).toBeTruthy());
    await click('Only favourites: 1');
    expect(listed()).toEqual(['robots']);
    expect(button('Remove th')).toBe(undefined);
  });

  it('hides the posts of an ignored author, says how many, and leaves favourites', async () => {
    const { store, offer } = await open();
    // Without its prompt, a possible match is stored but not shown: it does not count.
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'cooking' } }));
    await offer({ text: 'nearly cooking', author: 'Ada Kim' });
    await until(() => expect(button('Possible matches (1)')).toBeTruthy());
    await act(() => store.change({ type: 'remove-prompt', id: 'p' }));
    await until(() => expect(button('Possible matches')).toBe(undefined));

    await offer({ text: 'robots', author: 'Ada Kim' }, { text: 'gardens', author: 'Ada Kim' }, { text: 'music', author: 'Ada Kim' }, { text: 'trains', author: 'Mei Tanaka' });
    await click('Favourite', card('music'));
    await until(() => expect(button('Only favourites: 1')).toBeTruthy());
    await click('More actions', card('robots'));
    expect([...document.querySelectorAll('.menu-label')].map(({ textContent }) => textContent)).toEqual(['Keep this post, whatever my prompts are', 'Ignore everything by Ada Kim', 'Ignore everything from X']);
    await click('Ignore everything by Ada Kim');
    await until(() => expect(messages()).toEqual(['Ignoring everybody called Ada Kim. 2 posts are hidden.']));
    expect(listed().sort()).toEqual(['music', 'trains']);
    await click('Undo');
    await until(() => expect(listed()).toHaveLength(4));
  });

  it('applies every ignore list to what is already collected, however an address is written', async () => {
    const { store, offer } = await open();
    await offer({ text: 'robots', url: 'https://x.com/ada/status/1' }, { text: 'gardens', url: 'https://x.com/ada/status/2' });
    for (const [list, value, left] of [['links', 'https://x.com/ada/status/1/', 1], ['links', 'https://x.com/ada/status/1?utm_source=share', 1], ['words', 'Gardens', 1], ['sites', 'https://www.x.com/home', 0]]) {
      await act(() => store.change({ type: 'ignore', list, value }));
      await until(() => expect(listed(), value).toHaveLength(left));
      await act(() => store.change({ type: 'stop-ignoring', list, value: store.settings.ignored[list][0] }));
      await until(() => expect(listed(), value).toHaveLength(2));
    }
  });

  it('tells people with similar names apart, and finds one of 500 by typing', async () => {
    const { store, offer } = await open();
    await offer({ text: 'robots', author: 'John Smith', authorUrl: 'https://x.com/john' }, { text: 'gardens', author: 'John Smith', authorUrl: 'https://x.com/smith' }, { text: 'music', author: 'John Smithson', authorUrl: 'https://x.com/johnson' });
    const options = () => [...document.querySelectorAll('[role="option"]')].map(({ textContent }) => textContent).sort();
    await click('Author');
    expect(options()).toEqual(['Any author', 'John Smith johnX1', 'John Smith smithX1', 'John SmithsonX1']);
    await click('Author');

    for (let first = 0; first < 500; first += 100) {
      await act(() => store.command(MESSAGE.RESTORE_POSTS, { posts: Array.from({ length: 100 }, (_, i) => ({ key: `u:${first + i}`, site: 'example.org', url: '', author: `Person ${first + i}`, text: `Post ${first + i}`, at: first + i })) }));
    }
    await until(() => expect(store.view.list).toHaveLength(503));
    await click('Author');
    expect(options()).toHaveLength(101);
    expect(document.querySelector('.author-menu').textContent).toMatch(/403 more authors\. Type a name to find them\.$/);
    await type('437 PERSON');
    expect(options()).toEqual(['Person 437example.org1']);
    await press('Enter', document.activeElement);
    expect(listed()).toEqual(['Post 437']);
    expect(document.activeElement).toBe(button('Author: Person 437'));
  });

  it('says which of two people with one name is meant, and that for some posts nobody knows', async () => {
    const { offer } = await open();
    const ada = { author: 'Ada Kim' };
    await offer({ ...ada, text: 'one' }, { ...ada, text: 'two', authorUrl: 'https://x.com/ada_kim' }, { ...ada, text: 'three', authorUrl: 'https://x.com/in/%E9%98%BF%E8%BE%BE-7f3a' }, { text: 'four', author: 'Mei Tanaka', authorUrl: 'https://x.com/mei' });
    await click('Author');
    const options = () => [...document.querySelectorAll('[role="option"]')].map(({ textContent }) => textContent).sort();
    expect(options()).toEqual(['Ada Kim ada_kimX1', 'Ada Kim profile not knownX1', 'Ada Kim 阿达-7f3aX1', 'Any author', 'Mei TanakaX1']);
    await type('7F3A');
    expect(options()).toEqual(['Ada Kim 阿达-7f3aX1']);
  });

  it('finds an author however the name and the keyboard write an apostrophe', async () => {
    const { offer } = await open();
    await offer({ text: 'robots', author: 'Dara O’Brien' }, { text: 'gardens', author: 'Mei Tanaka' });
    await click('Author');
    await type("o'brien");
    expect([...document.querySelectorAll('[role="option"]')].map(({ textContent }) => textContent)).toEqual(['Dara O’BrienX1']);
  });

  it('keeps the author somebody chose, with the name, when posts arrive and when all are gone', async () => {
    const { store, offer } = await open();
    await offer({ text: 'one', author: 'Ada Kim' }, { text: 'two', author: 'Ada Kim' }, { text: 'three', author: 'Mei Tanaka' });
    await click('Ada Kim', card('one'));
    expect(listed().sort()).toEqual(['one', 'two']);
    const filter = () => button('Author');
    expect(nameOf(filter())).toBe('Author: Ada Kim');

    // One with her address: now that is what tells her from others.
    await offer({ text: 'four', author: 'Ada Kim', authorUrl: 'https://x.com/ada' });
    expect(listed().sort()).toEqual(['four', 'one', 'two']);
    await act(() => store.command(MESSAGE.REMOVE_POSTS, { rows: store.posts.filter(({ author }) => author === 'Ada Kim').map(({ row }) => row) }));
    await until(() => expect(listed()).toEqual([]));
    expect(document.querySelector('.nothing').textContent).toMatch(/^No post fits these filters/);
    expect([nameOf(filter()), filter().textContent]).toEqual(['Author: Ada Kim', 'Ada Kim']);
    await act(() => filter().click());
    expect([...document.querySelectorAll('[role="option"]')].map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([['Any author', 'false'], ['Ada Kim0', 'true'], ['Mei TanakaX1', 'false']]);
  });

  it('keeps the lines of the open menu in their order, and the mark on its author, when posts arrive', async () => {
    const { offer } = await open();
    await offer({ text: 'one', author: 'Ada Kim' }, { text: 'two', author: 'Ada Kim' }, { text: 'three', author: 'Ben Roe' });
    await click('Author');
    const field = document.activeElement;
    const lines = () => [...document.querySelectorAll('[role="option"]')].map((line) => `${line.id === field.getAttribute('aria-activedescendant') ? '> ' : ''}${line.textContent}`);
    await press('ArrowDown', field);
    await press('ArrowDown', field);
    expect(lines()).toEqual(['Any author', 'Ada KimX2', '> Ben RoeX1']);
    await offer({ text: 'four', author: 'Cleo Fox' }, { text: 'five', author: 'Cleo Fox' }, { text: 'six', author: 'Cleo Fox' }, { text: 'seven', author: 'Ben Roe' });
    expect(lines()).toEqual(['Any author', 'Ada KimX2', '> Ben RoeX2', 'Cleo FoxX3']);
    await press('Enter', field);
    expect(listed().sort()).toEqual(['seven', 'three']);
  });

  it('says where a post went when it moves to another list', async () => {
    const { store, offer } = await open();
    await offer({ text: 'robots' }, { text: 'gardens' });
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
    await until(() => expect(listed()).toEqual(['robots']));
    await click('1 collected earlier no longer matches your prompts');
    await click('More actions', card('gardens'));
    await click('Keep this post');
    await until(() => expect(messages()).toEqual(['The post is kept now, so it moved to your list.']));
    expect(card('gardens').textContent).toMatch(/Kept by you/);
    await click('More actions', card('gardens'));
    await click('Stop keeping this post');
    await until(() => expect(messages()).toEqual(['The post is kept now, so it moved to your list.', 'The post is no longer kept, so it left this list.']));
  });

  it('shows on every kept post that it is kept', async () => {
    const { offer } = await open();
    await offer({ text: 'robots', author: 'Ada Kim' });
    const mark = () => card('robots').querySelector('.kept');
    expect(mark()).toBe(null);
    await click('More actions', card('robots'));
    await click('Keep this post');
    await until(() => expect(messages()).toEqual(['The post by Ada Kim is kept now.']));
    expect(mark().textContent).toBe('Kept');
    await click('Undo');
    await until(() => expect(mark()).toBe(null));
  });

  it('takes a mark back completely, and says that a favourite was taken away', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
    await offer({ text: 'nearly robots', author: 'Ada Kim' }, { text: 'robots', author: 'Mei Tanaka' });
    await click('Possible matches (1)');
    const post = () => store.posts.find(({ text }) => text === 'nearly robots');
    await click('Favourite', card('nearly robots'));
    await until(() => expect(messages()).toEqual(['The post by Ada Kim is a favourite now, so it moved to your list.']));
    expect(post()).toMatchObject({ favourite: true, collected: true });
    await click('Undo');
    await until(() => expect(post()).toMatchObject({ favourite: false, collected: false }));
    await until(() => expect(spoken()).toBe('Undone.'));

    // The heart says that it is a favourite. That it was one is said, wherever the post is.
    await click('Favourite', card('robots'));
    await until(() => expect(spoken()).toBe('The post by Mei Tanaka is a favourite now.'));
    expect(messages()).toEqual([]);
    await click('Favourite', card('robots'));
    await until(() => expect(messages()).toEqual(['The post by Mei Tanaka is no longer a favourite.']));
    await click('Undo');
    await until(() => expect(post()).toBeTruthy());
    await until(() => expect(store.posts.find(({ text }) => text === 'robots').favourite).toBe(true));

    await click('Topic: ', card('robots'));
    await click('Culture');
    await until(() => expect(spoken()).toBe('The post by Mei Tanaka has the topic Culture now.'));
  });

  it('says that there is more under the list, opens it, and says how long it stays', async () => {
    const { store, offer } = await open();
    const below = () => [...document.querySelectorAll('.filters [aria-label="Below the list"] button')].map(({ textContent }) => textContent);
    await offer({ text: 'gardens' });
    expect(below()).toEqual([]);
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
    await offer({ text: 'robots' }, { text: 'nearly robots' });
    await until(() => expect(below()).toEqual(['1 possible match', '1 collected earlier']));
    expect(listed()).toEqual(['robots']);
    await click('1 possible match');
    expect(listed()).toEqual(['robots', 'nearly robots']);
    expect(button('Possible matches (1)').getAttribute('aria-expanded')).toBe('true');
    expect(button('Possible matches (1)').parentElement.textContent).toContain(`It is kept for ${UNCOLLECTED_DAYS} days at most. To hold on to it, mark it as a favourite or keep it.`);
    await click('1 possible match');
    expect(listed()).toEqual(['robots', 'nearly robots']);
  });

  it('says over the possible matches why nobody is asked about them any more', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
    await offer({ text: 'nearly robots' });
    const said = () => button('Possible matches').parentElement.textContent;
    await until(() => expect(said()).toMatch(/keep it\. $/));
    await act(() => {
      store.settings = { ...store.settings, secondOpinion: { ...store.settings.secondOpinion, cloud: 'openai' } };
      store.status = { ...store.status, cloud: { state: 'no-key', provider: 'openai', error: '', usedToday: 0 } };
      store.changed();
    });
    expect(said()).toMatch(/keep it\. Second opinions have stopped: there is no key for OpenAI\.$/);
  });

  it('names the order on its button', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }));
    await offer({ text: 'robots' });
    await until(() => expect(button('robots').disabled).toBe(false));
    await click('robots');
    expect(nameOf(button('Order'))).toBe('Order: strongest match first');
    await click('Order');
    await click('Newest first');
    expect(nameOf(button('Order'))).toBe('Order: newest first');
  });

  it('gives the focus to "All" when another window takes away the prompt that had it', async () => {
    const { store, offer } = await open();
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'first', text: 'robots' } }));
    await act(() => store.change({ type: 'add-prompt', prompt: { id: 'second', text: 'music' } }));
    await offer({ text: 'robots' });
    await until(() => expect(button('music').disabled).toBe(false));
    button('music').focus();
    await act(() => store.change({ type: 'edit-prompt', id: 'second', enabled: false }));
    await until(() => expect(button('music')).toBe(undefined));
    expect(nameOf(document.activeElement)).toMatch(/^All/);

    // It is still there, but nobody can press it: the model has not read what it says now.
    button('robots').focus();
    await act(() => {
      store.readings = {};
      store.studied = undefined;
      store.changed();
    });
    expect(button('robots').disabled).toBe(true);
    expect(nameOf(document.activeElement)).toMatch(/^All/);
  });

  it('shows a text as it was written, and copies its address', async () => {
    const { offer } = await open();
    const text = `${'a'.repeat(64)}🎉 and more`;
    await offer({ text, url: 'https://x.com/ada/status/1' });
    expect(listed()).toEqual([text]);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await click('More actions');
    await click('Copy link');
    await until(() => expect(messages()).toEqual(['Link copied.']));
    expect(writeText).toHaveBeenCalledWith('https://x.com/ada/status/1');
  });

  it('leads out of an empty list', async () => {
    const { store, offer, show } = await open();
    await click('Write a prompt');
    expect(show).toHaveBeenCalledWith('prompts');
    await offer({ text: 'robots', author: 'Ada Kim' });
    await act(() => store.choose({ words: 'submarine' }));
    expect(listed()).toEqual([]);
    await click('Clear filters', document.querySelector('.nothing'));
    expect(listed()).toEqual(['robots']);
    await act(() => store.change({ type: 'ignore', list: 'authors', value: 'Ada Kim' }));
    await until(() => expect(button('See the ignore lists')).toBeTruthy());
    await click('See the ignore lists');
    expect(show).toHaveBeenLastCalledWith('settings');
  });
});
