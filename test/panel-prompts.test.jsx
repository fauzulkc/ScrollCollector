// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { useRef } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE } from '../lib/messages.js';
import { PromptsPage } from '../panel/pages/PromptsPage.jsx';
import { Welcome } from '../panel/pages/Welcome.jsx';
import { Store } from '../panel/store.js';
import { Notices, useStore } from '../panel/ui.jsx';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const FEED = page('https://x.com/home');

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
});
afterEach(() => render(null, document.body));

/** A panel page that talks to a real worker with a model that knows five subjects. */
async function start({ Page = Prompts, changes = [], posts = [], engine = createFakeEngine() } = {}) {
  const { browser } = createFakeBrowser();
  const app = createApp({ browser, loadEngine: engine.load, LanguageModel: undefined });
  await app.start();
  const listeners = [];
  const asked = [];
  /** Every request passes through here, so that a test can hold one back. */
  const world = { deliver: (message) => send(app, message) };
  const sendMessage = (message) => {
    asked.push(message);
    return world.deliver(message);
  };
  browser.runtime.sendMessage = async (message) => listeners.forEach((listener) => listener(structuredClone(message), { id: 'scrollcollector' }));
  const store = new Store({
    browser: { ...browser, runtime: { ...browser.runtime, onMessage: { addListener: (listener) => listeners.push(listener) }, sendMessage } },
    openFile: async (path) => new Response(await readFile(path))
  });
  await store.open();
  if (Page === Prompts) await store.change({ type: 'set', name: 'hasStarted', value: true });
  for (let from = 0; from < posts.length; from += 8) await send(app, { type: MESSAGE.POSTS, posts: posts.slice(from, from + 8).map((post, i) => ({ key: `x:${from + i}`, url: '', author: '', authorUrl: '', ad: false, image: '', ...post })) }, FEED);
  for (const change of changes) await store.change(change);
  await store.last;
  const shown = [];
  const draw = (isShown = true) => render(<Page store={store} isShown={isShown} show={(name) => shown.push(name)} />, document.body);
  draw();
  return { app, store, engine, asked, world, shown, draw, reads: () => asked.filter(({ type }) => type === MESSAGE.READ_PROMPT).map(({ text }) => text) };
}

/** Like panel/App.jsx, which does not draw a page again until somebody can see it. */
function Prompts({ store, isShown, show }) {
  useStore(store);
  const drawn = useRef();
  if (isShown) drawn.current = <PromptsPage store={store} show={show} />;
  return <>{drawn.current}<Notices store={store} /></>;
}
function FirstStart({ store }) {
  useStore(store);
  return <><Welcome store={store} /><Notices store={store} /></>;
}

const all = (selector) => [...document.querySelectorAll(selector)];
const nameOf = (element) => element.getAttribute('aria-label') ?? element.textContent.trim();
const button = (name) => all('button').find((element) => nameOf(element) === name);
const box = (at = 0) => all('textarea')[at];
const titles = () => all('.prompts-list h3').map((title) => title.textContent);
const rowOf = (title) => all('.prompts-list > li').find((row) => row.querySelector('h3')?.textContent === title);
const text = (selector = 'body') => document.querySelector(selector)?.textContent ?? '';
const isOn = (name) => button(name).getAttribute('aria-checked') === 'true';
/** After an event the page is drawn before the next one can arrive. */
const drawn = () => new Promise((resolve) => setTimeout(resolve));
const seen = (assertion) => vi.waitFor(assertion, { interval: 10 });
const type = (element, words) => {
  element.value = words;
  element.dispatchEvent(new Event('input', { bubbles: true }));
};
const press = (element, key, options) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
const repeated = (words, count) => Array.from({ length: count }, (_, i) => ({ text: `${words} ${i}` }));
const prompt = (id, words, more) => ({ type: 'add-prompt', prompt: { id, text: words, ...more } });

/** What the Posts page lists under a prompt. */
function listed(store, id) {
  store.choose({ prompt: id });
  const { list, possible } = store.view;
  store.choose({ prompt: null });
  return [list.length, possible.length];
}

describe('a new prompt', () => {
  it('is saved exactly as written, comes first, and the box is ready for the next one', async () => {
    const { store } = await start({ changes: [prompt('a', 'gardens')] });
    type(box(), 'Robots,  and\nwhat they cost');
    await seen(() => expect(button('Add prompt')).toBeTruthy());
    button('Add prompt').click();
    await seen(() => expect(titles()).toEqual(['Robots,  and\nwhat they cost', 'gardens']));
    expect(store.settings.prompts[0]).toMatchObject({ name: '', text: 'Robots,  and\nwhat they cost', enabled: true, collects: true });
    await seen(() => expect(box().value).toBe(''));
    expect(document.activeElement).toBe(box());
    expect(text('.prompts > [role=status]')).toBe('Posts that match any of 2 prompts are collected.');
  });

  it('is saved with Enter, while Shift and Enter start a new line', async () => {
    const { store } = await start();
    type(box(), 'robots');
    await seen(() => expect(button('Add prompt')).toBeTruthy());
    press(box(), 'Enter', { shiftKey: true });
    press(box(), 'Enter', { isComposing: true });
    expect(store.settings.prompts).toEqual([]);
    press(box(), 'Enter');
    await seen(() => expect(titles()).toEqual(['robots']));
  });

  it('says before it is saved that it will decide what is collected', async () => {
    await start();
    expect(text('.prompts > [role=status]')).toBe('No prompt collects, so every post you scroll past is collected.');
    type(box(), 'robots');
    await seen(() => expect(text('.prompt-editor')).toContain('Once you add it, posts that do not match are no longer collected or listed.'));
    press(box(), 'Enter');
    await seen(() => expect(text('.prompts > [role=status]')).toBe('Posts that match “robots” are collected.'));
  });
});

describe('what the words would find', () => {
  const posts = [...repeated('robots', 5), ...repeated('nearly robots', 3), ...repeated('gardens', 4)];

  it('is said while they are written, and equals the lists once they are saved', async () => {
    const { store } = await start({ posts });
    type(box(), 'robots');
    await seen(() => expect(text('.prompt-found')).toBe('Looking through your posts…'));
    await seen(() => expect(text('.prompt-found')).toBe('5 of your 12 posts match, 3 more possibly'));
    expect(all('.prompt-examples li').map((line) => line.textContent)).toEqual(['robots 4', 'robots 3', 'robots 2']);
    press(box(), 'Enter');
    await seen(() => expect(rowOf('robots')?.textContent).toContain('5 posts match, 3 more possibly'));
    expect(listed(store, store.settings.prompts[0].id)).toEqual([5, 3]);
  });

  it('asks the model once for words typed in one go, and shows the last answer', async () => {
    const { reads, world } = await start({ posts });
    /** @type {(() => void)[]} */
    const held = [];
    const { deliver } = world;
    world.deliver = async (message) => {
      if (message.type === MESSAGE.READ_PROMPT) await new Promise((resolve) => held.push(resolve));
      return deliver(message);
    };
    for (const words of ['r', 'ro', 'rob', 'robo', 'robot', 'robots']) type(box(), words);
    await seen(() => expect(reads()).toEqual(['robots']));
    type(box(), 'gardens');
    await seen(() => expect(reads()).toEqual(['robots', 'gardens']));
    held[1]();
    await seen(() => expect(text('.prompt-found')).toBe('4 of your 12 posts match'));
    held[0]();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(text('.prompt-found')).toBe('4 of your 12 posts match');
    type(box(), '');
    await seen(() => expect(text('.prompt-found')).toBe(''));
  });

  it('is no number when there is nothing to count', async () => {
    const { reads } = await start({ changes: [prompt('a', 'robots')] });
    expect(rowOf('robots').textContent).not.toMatch(/\d|No post/);
    type(box(), 'gardens');
    await seen(() => expect(reads()).toEqual(['gardens']));
    await drawn();
    expect(text('.prompt-preview')).toBe('Short is fine; longer is not always better.');
    expect(text('.strictness')).not.toMatch(/\d/);
  });
});

describe('words in another language', () => {
  const LONG = 'The model on your computer reads English best. In other languages it finds few matches, often only possible ones. For English posts, write the prompt in English.';
  const SHORT = 'The model reads English best. In other languages it finds few matches.';

  it.each([['the model does not know', 'foreign robots'], ['Chrome takes for another language', 'gute rezepte für suppen']])('that %s have a note, while they are written and in the list', async (_, words) => {
    await start({ changes: [prompt('a', 'gardens')], posts: repeated('gardens', 2) });
    type(box(), words);
    await seen(() => expect(text('.prompt-preview')).toContain(LONG));
    press(box(), 'Enter');
    await seen(() => expect(rowOf(words)?.textContent).toContain(SHORT));
    expect(rowOf('gardens').textContent).not.toContain('English');
    type(box(), 'robots');
    await seen(() => expect(text('.prompt-found')).toBe('None of your 2 posts match'));
    await seen(() => expect(text('.prompt-preview')).not.toContain('English'));
  });

  it('have no note where nothing is found for another reason', async () => {
    const { store } = await start({ changes: [prompt('a', 'gute rezepte für suppen')] });
    await seen(() => expect(rowOf('gute rezepte für suppen').textContent).toContain(SHORT));
    await store.change({ type: 'edit-prompt', id: 'a', enabled: false });
    await seen(() => expect(rowOf('gute rezepte für suppen').textContent).toContain('Switched off, so it finds nothing.'));
    expect(rowOf('gute rezepte für suppen').textContent).not.toContain(SHORT);
  });
});

describe('words that are meant to keep something out', () => {
  it('have a hint that names them and leads to the ignore lists', async () => {
    const { shown } = await start({ posts: repeated('robots', 2) });
    type(box(), 'robots but not in hospitals');
    await seen(() => expect(text('.prompt-preview')).toContain('The model also looks for what comes after “but not”. To keep something out, use the ignore lists in Settings.'));
    button('ignore lists in Settings').click();
    expect(shown).toEqual(['settings']);
    expect(box().value).toBe('robots but not in hospitals');
    type(box(), 'robots');
    await seen(() => expect(text('.prompt-preview')).not.toContain('Settings'));
  });

  it('have none in another language, where they can mean something else', async () => {
    await start();
    type(box(), 'suppen no porto');
    await seen(() => expect(text('.prompt-preview')).toContain('reads English best'));
    expect(text('.prompt-preview')).not.toContain('Settings');
  });
});

it('every number is the length of a list on the Posts page', async () => {
  const { store } = await start({
    posts: [...repeated('robots', 6), ...repeated('nearly robots', 4), ...repeated('gardens', 5), ...repeated('robots and gardens', 2), ...repeated('music', 3)],
    changes: [
      { type: 'ignore', list: 'words', value: '3' },
      prompt('a', 'robots'), prompt('b', 'gardens', { collects: false }), prompt('c', 'music'), prompt('d', 'trains')
    ]
  });
  const numbers = (title) => (rowOf(title).textContent.match(/(\d+|No) posts? match(?:es)?(?:, (\d+))?/) ?? []).slice(1).map((number) => Number(number) || 0);
  for (const { id, text: title } of store.settings.prompts) expect(numbers(title)).toEqual(listed(store, id));
  expect(numbers('robots')).toEqual([7, 3]);
  await seen(() => expect(text('.strictness')).toMatch(/\d+ posts/));
  const choices = all('.strictness label').map((choice) => choice.textContent);
  for (const [i, value] of ['fewer', 'balanced', 'more'].entries()) {
    await store.change({ type: 'set', name: 'strictness', value });
    await store.last;
    expect(choices[i]).toContain(`${store.view.all} posts`);
  }
});

describe('half-written words', () => {
  it('stay when they cannot be saved, with the reason beside them', async () => {
    const { store } = await start({ changes: [prompt('a', 'robots')] });
    for (const [words, reason] of [['   ', 'Write what you are looking for.'], ['ROBOTS ', 'You already have a prompt with these words.'], ['robots '.repeat(150), 'A prompt can have at most 1000 characters.']]) {
      type(box(), words);
      await seen(() => expect(button('Add prompt')).toBeTruthy());
      button('Add prompt').click();
      await seen(() => expect(text('.prompt-refusal')).toBe(reason));
      expect(box().value).toBe(words);
      expect(box().getAttribute('aria-invalid')).toBe('true');
      expect(text('.prompt-found')).toBe('');
      expect(document.activeElement).toBe(box());
    }
    expect(store.settings.prompts).toHaveLength(1);
    type(box(), 'robots at home');
    await seen(() => expect(text('.prompt-refusal')).toBe(''));

    type(box(), 'Robots');
    await drawn();
    press(box(), 'Enter');
    await seen(() => expect(text('.prompt-refusal')).toBe('You already have a prompt with these words.'));
    await store.change({ type: 'remove-prompt', id: 'a' });
    await seen(() => expect(text('.prompt-refusal')).toBe(''));
    expect(box().value).toBe('Robots');
  });

  it('outlive a change that arrives, another page, and the panel itself', async () => {
    const { store, draw } = await start({ changes: [prompt('a', 'robots')] });
    type(box(), 'trains I might take');
    button('Edit “robots”').click();
    await seen(() => expect(box(1)?.value).toBe('robots'));
    expect(document.activeElement).toBe(box(1));
    type(box(1), 'robots in hospitals');
    await store.change(prompt('b', 'gardens'));
    await store.last;
    draw(false);
    await store.change({ type: 'edit-prompt', id: 'a', name: 'Machines' });
    await store.last;
    draw(true);
    await seen(() => expect(titles()).toEqual(['gardens']));
    expect([box().value, box(1).value]).toEqual(['trains I might take', 'robots in hospitals']);
    render(null, document.body);
    draw();
    expect([box().value, box(1).value]).toEqual(['trains I might take', 'robots in hospitals']);
  });

  it('can be brought back after Cancel and after Escape', async () => {
    const { store } = await start({ changes: [prompt('a', 'robots')] });
    button('Edit “robots”').click();
    await seen(() => expect(box(1)).toBeTruthy());
    type(box(1), 'robots in hospitals');
    await seen(() => expect(box(1).value).toBe('robots in hospitals'));
    button('Cancel “robots”').click();
    await seen(() => expect(text('.notice')).toContain('Your changes to “robots” were not saved.'));
    expect(document.activeElement).toBe(button('Edit “robots”'));
    button('Undo').click();
    await seen(() => expect(document.activeElement).toBe(box(1)));
    expect(box(1).value).toBe('robots in hospitals');
    type(box(1), 'robots');
    await seen(() => expect(box(1).value).toBe('robots'));
    press(box(1), 'Escape');
    await seen(() => expect(box(1)).toBeUndefined());
    expect(store.notices).toEqual([]);

    type(box(), 'trains');
    await seen(() => expect(button('Cancel your new prompt')).toBeTruthy());
    press(box(), 'Escape');
    await drawn();
    expect(box().value).toBe('trains');
    button('Cancel your new prompt').click();
    await seen(() => expect(text('.notice')).toContain('Your new prompt was not saved.'));
    expect(box().value).toBe('');
    button('Undo').click();
    await seen(() => expect(box().value).toBe('trains'));
  });
});

describe('a prompt in the list', () => {
  const three = [prompt('a', 'robots', { name: 'Machines' }), prompt('b', 'gardens'), prompt('c', 'music')];

  it('can be renamed and reworded, and the focus returns to where that started', async () => {
    const { store } = await start({ changes: three });
    button('Edit “Machines”').click();
    await seen(() => expect(box(1)?.value).toBe('robots'));
    type(box(1), 'robots in hospitals');
    await drawn();
    type(all('.prompts-list input')[0], 'Nurses made of steel');
    await drawn();
    button('Save “Machines”').click();
    await seen(() => expect(titles()).toEqual(['Nurses made of steel', 'gardens', 'music']));
    expect(store.settings.prompts[0]).toMatchObject({ id: 'a', name: 'Nurses made of steel', text: 'robots in hospitals' });
    expect(document.activeElement).toBe(button('Edit “Nurses made of steel”'));
  });

  it('moves up and down with buttons that keep the focus and say the new place', async () => {
    const { store } = await start({ changes: three });
    const down = button('Move “Machines” down');
    down.focus();
    down.click();
    await seen(() => expect(titles()).toEqual(['gardens', 'Machines', 'music']));
    expect(document.activeElement).toBe(button('Move “Machines” down'));
    expect(text('.prompts-list + [role=status]')).toBe('“Machines” is now 2 of 3.');
    button('Move “Machines” down').click();
    await seen(() => expect(titles()).toEqual(['gardens', 'music', 'Machines']));
    expect(button('Move “Machines” down').getAttribute('aria-disabled')).toBe('true');
    button('Move “Machines” down').click();
    button('Move “music” up').click();
    await seen(() => expect(titles()).toEqual(['music', 'gardens', 'Machines']));
    expect(store.settings.prompts.map(({ id }) => id)).toEqual(['c', 'b', 'a']);
  });

  it('has two switches, and the last one that collects says what that changes and can be undone', async () => {
    const { store } = await start({ changes: [...three, { type: 'edit-prompt', id: 'c', collects: false }], posts: repeated('music', 2) });
    expect(text('.prompts > [role=status]')).toBe('Posts that match any of 2 prompts are collected.');
    button('Collects: “gardens”').click();
    await seen(() => expect(isOn('Collects: “gardens”')).toBe(false));
    expect(text('.prompts > [role=status]')).toBe('Posts that match “Machines” are collected.');
    expect(store.notices).toEqual([]);

    button('On: “Machines”').click();
    await seen(() => expect(text('.notice')).toContain('No prompt collects, so every post you scroll past is collected.'));
    await seen(() => expect(text('.prompts > [role=status]')).toBe('No prompt collects, so every post you scroll past is collected.'));
    expect(rowOf('Machines').textContent).toContain('Switched off, so it finds nothing.');
    expect(button('Collects: “Machines”').disabled).toBe(true);
    button('Undo').click();
    await seen(() => expect(isOn('On: “Machines”')).toBe(true));
    expect(text('.prompts > [role=status]')).toBe('Posts that match “Machines” are collected.');
  });

  it('is removed at once and comes back as it was, at its place', async () => {
    const { store } = await start({ changes: [...three, { type: 'edit-prompt', id: 'b', enabled: false, collects: false }], posts: [...repeated('robots', 3), ...repeated('music', 1)] });
    const before = store.settings.prompts;
    button('Remove “gardens”').click();
    await seen(() => expect(titles()).toEqual(['Machines', 'music']));
    await seen(() => expect(text('.notice')).toContain('“gardens” was removed.'));
    expect(document.activeElement).toBe(button('Edit “music”'));
    button('Undo').click();
    await seen(() => expect(store.settings.prompts).toEqual(before));
    await seen(() => expect(document.activeElement).toBe(button('Edit “gardens”')));
    await seen(() => expect(isOn('On: “gardens”')).toBe(false));

    button('Remove “Machines”').click();
    await seen(() => expect(titles()).toEqual(['gardens', 'music']));
    await seen(() => expect(text('.notice')).toContain('“Machines” was removed. 3 posts are no longer listed.'));
    button('Remove “music”').click();
    await seen(() => expect(titles()).toEqual(['gardens']));
    await seen(() => expect(text('.notices')).toContain('“music” was removed. No prompt collects, so every post you scroll past is collected.'));
    expect(document.activeElement).toBe(button('Edit “gardens”'));
    button('Remove “gardens”').click();
    await seen(() => expect(titles()).toEqual([]));
    expect(document.activeElement).toBe(box());
  });

  it('comes back from another page without taking the focus when the page is opened again', async () => {
    const { store, draw } = await start({ changes: three });
    button('Remove “gardens”').click();
    await seen(() => expect(text('.notice')).toContain('“gardens” was removed.'));
    draw(false);
    button('Undo').click();
    await seen(() => expect(store.settings.prompts).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 1050));
    document.activeElement.blur();
    draw(true);
    await seen(() => expect(titles()).toEqual(['Machines', 'gardens', 'music']));
    expect(document.activeElement).toBe(document.body);
  });

  it('opens its posts from its number', async () => {
    const { store, shown } = await start({ changes: three, posts: repeated('music', 2) });
    store.choose({ prompt: 'a', words: 'something', favourites: true });
    button('2 posts match. Open the posts of “music”').click();
    expect(shown).toEqual(['posts']);
    expect(store.view.list).toHaveLength(2);
  });

  it('says when the model never read it, and is read again on request', async ({ onTestFinished }) => {
    const writing = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => writing.mockRestore());
    const engine = createFakeEngine();
    engine.fails = true;
    const { store } = await start({ engine, changes: [prompt('a', 'robots')] });
    await seen(() => expect(rowOf('robots').textContent).toContain('Finds nothing yet: the model on your computer could not be started, so it never read this prompt.'));
    expect(text('.prompts > [role=status]')).toBe('Nothing is collected until the model on your computer can be started. Then posts that match “robots” are collected.');
    type(box(), 'gardens');
    await seen(() => expect(text('.prompt-found')).toBe('The model on your computer does not answer, so nothing can be counted now. You can save the prompt all the same.'));
    button('Read it now: “robots”').click();
    await seen(() => expect(text('.notice')).toContain('The model on your computer still does not start.'));
    engine.fails = false;
    button('Read it now: “robots”').click();
    await seen(() => expect(rowOf('robots').textContent).not.toContain('Finds nothing yet'));
    expect(store.settings.prompts).toHaveLength(1);
  });
});

it('says what is collected while it is paused, and when no site is switched on', async () => {
  const { store } = await start({ changes: [prompt('a', 'robots'), { type: 'set', name: 'paused', value: true }] });
  expect(text('.prompts > [role=status]')).toBe('Paused. When you continue, posts that match “robots” are collected.');
  button('Remove “robots”').click();
  await seen(() => expect(text('.notice')).toContain('“robots” was removed. Paused. When you continue, every post you scroll past is collected.'));
  expect(text('.prompts > [role=status]')).toBe('Paused. When you continue, every post you scroll past is collected.');
  for (const { host } of store.settings.sites) await store.change({ type: 'set-site', host, enabled: false });
  await seen(() => expect(text('.prompts > [role=status]')).toBe('No site is switched on, so nothing is collected. Choose sites in Settings.'));
});

describe('the first start', () => {
  const says = () => text('.welcome');

  it('says what is read, what never is and where it stays, and accepts nothing beforehand', async () => {
    const { store } = await start({ Page: FirstStart });
    for (const words of ['LinkedIn', 'Hacker News', 'posts that appear on your screen', 'anything you type, private messages, other websites', 'Kept on this computer', 'No account', 'unless you switch on a cloud service yourself', 'by a small model inside the extension', 'By pressing it you agree to the above.']) expect(says()).toContain(words);
    expect(document.querySelectorAll('input, [aria-checked]')).toHaveLength(0);
    expect(store.settings.hasStarted).toBe(false);
  });

  it('starts with the words in the box, both sent at once', async () => {
    const { store, asked } = await start({ Page: FirstStart });
    button('Easy recipes').click();
    await seen(() => expect(box().value).toBe('Easy recipes'));
    expect(document.activeElement).toBe(box());
    press(box(), 'Enter');
    expect(asked.filter(({ type: kind }) => kind === MESSAGE.CHANGE_SETTINGS)).toEqual([]);
    button('Start collecting').click();
    expect(asked.filter(({ type: kind }) => kind === MESSAGE.CHANGE_SETTINGS)).toHaveLength(2);
    await seen(() => expect(store.settings.hasStarted).toBe(true));
    expect(store.settings.prompts.map(({ text: words }) => words)).toEqual(['Easy recipes']);
    await seen(() => expect(localStorage.getItem('half-written-prompts')).toBe('{}'));
  });

  it('explains what is missing, and does not start', async () => {
    const { store } = await start({ Page: FirstStart });
    button('Start collecting').click();
    await seen(() => expect(says()).toContain('Write what you are looking for.'));
    expect(document.activeElement).toBe(box());
    expect(store.settings).toMatchObject({ hasStarted: false, prompts: [] });
  });

  it('can collect everything, and keeps the words that were begun for the Prompts page', async () => {
    const { store } = await start({ Page: FirstStart });
    type(box(), 'robots and');
    await seen(() => expect(all('.welcome-examples.is-away')).toHaveLength(1));
    button('Collect everything for now').click();
    await seen(() => expect(store.settings).toMatchObject({ hasStarted: true, prompts: [] }));
    render(null, document.body);
    render(<Prompts store={store} isShown show={() => {}} />, document.body);
    expect(box().value).toBe('robots and');
  });
});
