// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOPICS } from '../lib/matching/topics.js';
import { MESSAGE } from '../lib/messages.js';
import { startDownload } from '../lib/opinions/browser.js';
import { defaultSettings } from '../lib/settings/settings.js';
import { DEFAULT_SITES, EVERY_PAGE, pagesOf } from '../lib/sites.js';
import { SettingsPage } from '../panel/pages/SettingsPage.jsx';
import { readAuthor, readLink, readSite, readWord } from '../panel/settings/entries.js';
import { describeBrowserModel, describeService, whyNobodyIsAsked } from '../panel/settings/opinion-words.js';
import { Store } from '../panel/store.js';
import { Notices, useStore } from '../panel/ui.jsx';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page as webPage, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

vi.mock('../lib/opinions/browser.js', async (importOriginal) => ({ .../** @type {object} */ (await importOriginal()), startDownload: vi.fn() }));

const KEY = 'invented-key-for-tests-only-WXYZ';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  // happy-dom stores and draws nothing.
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { estimate: async () => ({ usage: 34_400_000 }) } });
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: true } });
  HTMLElement.prototype.showPopover ??= () => {};
});
afterEach(() => {
  render(null, document.body);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * The Settings page and a worker that talk to each other as in the browser. The test answers Chrome's questions
 * (`chrome.says`) and says what the worker reports about second opinions (`report`).
 */
async function open({ changes = [], posts = [], status = {}, stored = {} } = {}) {
  const fake = createFakeBrowser({ stored, allowed: DEFAULT_SITES.flatMap((site) => site.pages) });
  const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined, fetch: () => Promise.reject(new Error('no network in a test')) });
  await app.start();

  const chrome = { says: true, asked: /** @type {string[][]} */ ([]), givenBack: /** @type {string[][]} */ ([]), restart: vi.fn() };
  const permissions = {
    ...fake.browser.permissions,
    request: async ({ origins }) => {
      chrome.asked.push(origins);
      if (!chrome.says) return false;
      fake.allowed.push(...origins);
      await app.pages.accessChanged();
      return true;
    },
    remove: async ({ origins }) => {
      chrome.givenBack.push(origins);
      for (const origin of origins) if (fake.allowed.includes(origin)) fake.allowed.splice(fake.allowed.indexOf(origin), 1);
      await app.pages.accessChanged();
      return true;
    }
  };

  let reported = structuredClone({ ...app.status.current, ...status });
  /** Messages about second opinions, and how they are answered. */
  const opinions = { sent: /** @type {any[]} */ ([]), answer: async (/** @type {any} */ _message) => /** @type {any} */ ({ ok: true }) };
  const listeners = [];
  const browser = {
    ...fake.browser,
    permissions,
    runtime: {
      ...fake.browser.runtime,
      getManifest: () => ({ version: '1.2.3' }),
      reload: chrome.restart,
      onMessage: { addListener: (listener) => listeners.push(listener) },
      sendMessage: async (message) => {
        if (message.type === MESSAGE.GET_STATUS) return { ok: true, status: reported };
        if (![MESSAGE.SET_KEY, MESSAGE.TEST_PROVIDER, MESSAGE.BROWSER_MODEL_CHANGED].includes(message.type)) return send(app, message);
        opinions.sent.push(message);
        return opinions.answer(message);
      }
    }
  };
  fake.browser.runtime.sendMessage = async (message) => {
    if (message.type !== MESSAGE.STATUS) for (const listener of listeners) listener(structuredClone(message), { id: 'scrollcollector' });
  };

  const store = new Store({ browser, openFile: async (path) => new Response(await readFile(path)) });
  await store.open();
  const change = async (...wanted) => {
    for (const one of wanted) await store.change(one);
    await store.last;
  };
  const offer = async (...seen) => {
    await send(app, { type: MESSAGE.POSTS, posts: seen.map((post, i) => ({ key: `x:${post.text ?? i}`, url: '', author: '', authorUrl: '', text: 'something', ad: false, image: '', ...post })) }, webPage('https://x.com/home'));
    await store.last;
  };
  await change({ type: 'set', name: 'hasStarted', value: true });
  if (posts.length) await offer(...posts);
  await change(...changes);

  const show = vi.fn();
  const Page = () => <><SettingsPage store={useStore(store)} isShown show={show} /><Notices store={store} /></>;
  act(() => render(<Page />, document.body));
  return {
    app, store, chrome, opinions, show, change, offer,
    report: (part) => {
      reported = { ...reported, ...part };
      store.status = reported;
      store.changed();
    }
  };
}

/** What a screen reader calls a control. */
const nameOf = (element) => (element.getAttribute('aria-label') ?? (document.querySelector(`label[for="${element.id}"]`) ?? element).textContent).trim();
const controls = (name) => [...document.querySelectorAll('button, input, a')].filter((element) => nameOf(element) === name && !element.closest('[hidden]'));
/** The only control with this name. */
function control(name) {
  const found = controls(name);
  if (found.length !== 1) throw new Error(`${found.length} controls are called "${name}"`);
  return found[0];
}
/** act() draws the page before it returns, but lets nothing happen that has to be awaited. */
const click = (name) => act(() => control(name).click());
/** Types into a box. */
const type = (name, text) => act(() => {
  const box = control(name);
  box.focus();
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
});
/** Types into a box and presses Enter. */
function enter(name, text) {
  type(name, text);
  act(() => control(name).form.requestSubmit());
}
/** Opens or closes a part of the page by its heading. */
const unfold = (title, at = 0) => act(() => [...document.querySelectorAll('.fold-button')].filter((button) => button.querySelector('.fold-title').textContent === title)[at].click());
/** The text a person sees. */
function seen(root = document.body) {
  const copy = root.cloneNode(true);
  copy.querySelectorAll('[hidden]').forEach((element) => element.remove());
  return copy.textContent.replace(/\s+/g, ' ');
}
const until = (check) => vi.waitFor(check, { interval: 5 });
const sees = (...texts) => until(() => { for (const text of texts) expect(seen()).toContain(text); });
function choose(menu, item) {
  click(menu);
  click(item);
}

describe('sites', () => {
  it('asks Chrome for exactly the site, inside the key press, adds it and says so', async () => {
    const { store, chrome } = await open();
    enter('Add a site', 'https://www.Example.com/blog?page=1');
    expect(chrome.asked).toEqual([pagesOf('example.com')]);
    await sees('example.com was added to your sites.');
    expect(store.settings.sites.at(-1)).toEqual({ host: 'example.com', enabled: true });
    expect(control('Add a site').value).toBe('');
    expect(control('example.com').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(control('Add a site'));
  });

  it.each([
    ['', 'This is not the address of a website.'],
    ['not a site.com', 'This is not the address of a website.'],
    ['linkedin', 'This is not the address of a website.'],
    ['www.linkedin.com', 'LinkedIn is on the list already.'],
    ['https://m.facebook.com/groups', 'Facebook is on the list already.'],
    ['twitter.com', 'X is on the list already, but switched off.'],
    ['news.example.org', 'news.example.org is on the list already.']
  ])('refuses %j with a reason, keeps the text and asks nothing', async (text, reason) => {
    const { store, chrome } = await open({ changes: [{ type: 'set-site', host: 'news.example.org', enabled: true }, { type: 'set-site', host: 'x.com', enabled: false }] });
    const before = structuredClone(store.settings.sites);
    enter('Add a site', text);
    await sees(reason);
    expect(control('Add a site').value).toBe(text);
    expect(chrome.asked).toEqual([]);
    expect(store.settings.sites).toEqual(before);
  });

  it('adds nothing when Chrome is refused, and asks once for two quick clicks', async () => {
    const { store, chrome } = await open();
    chrome.says = false;
    type('Add a site', 'example.com');
    click('Add');
    click('Add');
    await sees('example.com was not added, because Chrome did not get your permission.');
    expect(chrome.asked).toHaveLength(1);
    expect(control('Add a site').value).toBe('example.com');
    expect(store.settings.sites).toHaveLength(DEFAULT_SITES.length);
  });

  it('gives Chrome’s access back with the site, and can undo both', async () => {
    const { store, chrome } = await open();
    enter('Add a site', 'example.com');
    await sees('example.com was added');
    click('Remove example.com');
    await sees('example.com was removed from the list. Posts you collected there stay.');
    expect(chrome.givenBack).toEqual([pagesOf('example.com')]);
    expect(store.settings.sites).toHaveLength(DEFAULT_SITES.length);
    click('Undo');
    await until(() => expect(store.settings.sites.at(-1).host).toBe('example.com'));
    expect(chrome.asked).toHaveLength(2);
  });

  it('keeps the access while another site of the list lies below: Chrome would take that away too', async () => {
    const { chrome } = await open();
    enter('Add a site', 'ycombinator.com');
    await sees('ycombinator.com was added');
    click('Remove ycombinator.com');
    await sees('ycombinator.com was removed');
    expect(chrome.givenBack).toEqual([]);
  });

  it('says which sites Chrome does not let it read, and asks again with Allow', async () => {
    const { store, chrome } = await open({ changes: [{ type: 'set-site', host: 'example.com', enabled: true }] });
    await sees('Chrome does not let ScrollCollector read this site.');
    chrome.says = false;
    click('Allow example.com');
    expect(chrome.asked).toEqual([pagesOf('example.com')]);
    await sees('example.com is still not read');
    chrome.says = true;
    control('Allow example.com').focus();
    click('Allow example.com');
    await until(() => expect(seen()).not.toContain('Chrome does not let'));
    expect(document.activeElement).toBe(control('Add a site'));
    expect(store.settings.sites.at(-1)).toEqual({ host: 'example.com', enabled: true });
  });

  it('says when a site cannot be read, is ignored, or has brought nothing yet', async () => {
    const { report, store } = await open({ changes: [{ type: 'ignore', list: 'sites', value: 'medium.com' }] });
    report({ troubledSites: ['linkedin.com'] });
    await sees('Its posts cannot be read at the moment.', 'You ignore medium.com, so nothing is collected here.');
    enter('Add a site', 'example.com');
    await sees('Nothing from here is in your collection yet.');
    click('Stop ignoring medium.com');
    await until(() => expect(store.settings.ignored.sites).toEqual([]));
    await until(() => expect(seen()).not.toContain('You ignore medium.com'));
  });

  it('asks before Chrome does when somebody switches a site on that it may not read', async () => {
    const { store, chrome } = await open({ changes: [{ type: 'set-site', host: 'example.com', enabled: false }] });
    chrome.says = false;
    click('example.com');
    expect(chrome.asked).toEqual([pagesOf('example.com')]);
    await sees('example.com stays off');
    expect(store.settings.sites.at(-1).enabled).toBe(false);
    chrome.says = true;
    click('example.com');
    await until(() => expect(store.settings.sites.at(-1).enabled).toBe(true));
  });

  it('reads every website only after its own question and Chrome’s', async () => {
    const { store, chrome } = await open({ changes: [{ type: 'set-second-opinion', value: { cloud: 'openai' } }] });
    expect(control('Every website').getAttribute('aria-checked')).toBe('false');
    click('Every website');
    await sees('your bank, your mail', 'Possible matches are also sent to OpenAI.');
    click('Cancel');
    await until(() => expect(seen()).not.toContain('Read every website?'));
    expect(chrome.asked).toEqual([]);

    chrome.says = false;
    click('Every website');
    click('Read every website');
    expect(chrome.asked).toEqual([[...EVERY_PAGE]]);
    await sees('Only the sites on your list are read');
    expect(store.settings.everySite).toBe(false);

    chrome.says = true;
    click('Every website');
    click('Read every website');
    await until(() => expect(store.settings.everySite).toBe(true));
    await sees('Every page you open is read');

    click('Every website');
    await until(() => expect(store.settings.everySite).toBe(false));
    // Chrome would take the access to the default sites away together with this one, so it is kept, and the page says so.
    expect(chrome.givenBack).toEqual([]);
    await sees('Only the sites above are read, but Chrome still allows every website.', 'this panel closes, and what you added yourself needs your permission again.');

    // They come back when the extension starts again.
    click('Give back the access to every website');
    await until(() => expect(chrome.restart).toHaveBeenCalledTimes(1));
    expect(chrome.givenBack).toEqual([[...EVERY_PAGE]]);
  });

  it('offers Allow when Chrome no longer lets it read every website', async () => {
    await open({ changes: [{ type: 'set', name: 'everySite', value: true }] });
    await sees('Chrome does not allow it, so only the sites on your list are read.');
    click('Allow every website');
    await sees('your bank, your mail');
    click('Read every website');
    await sees('Every page you open is read');
  });
});

describe('what is collected', () => {
  it('has both switches off, says what remembering does, and changes them', async () => {
    const { store } = await open();
    const remember = 'Remember posts that match nothing, for 14 days';
    await sees('They stay on this computer');
    for (const name of ['Promoted posts', remember]) expect(control(name).getAttribute('aria-checked')).toBe('false');
    click('Promoted posts');
    click(remember);
    await until(() => expect(store.settings).toMatchObject({ collectAds: true, rememberSkipped: true }));
  });
});

describe('ignored', () => {
  it.each([
    [readAuthor, '', 'Type the name'],
    [readAuthor, 'https://x.com/ada', 'This is an address.'],
    [readSite, 'gibberish', 'This is not the address of a website.'],
    [readSite, 'jane@example.com', 'This is an e-mail address.'],
    [readSite, 'co.uk', 'Many websites end with co.uk.'],
    [readSite, 'https://www.com.au/', 'Many websites end with com.au.'],
    [readWord, '', 'Type a word'],
    [readWord, 'crypto, giveaway', 'one word or phrase at a time'],
    [readWord, '#', 'A word needs at least one letter, digit or emoji.'],
    [readLink, 'abc', 'This is not a link.'],
    [readLink, 'not a url', 'This is not a link.'],
    [readLink, 'reddit', 'This is not a link.'],
    [readLink, 'https://example.com:99999/post', 'This is not a link.'],
    [readLink, 'https://www.example.com/?utm_source=share', 'This is a whole website. Add example.com to the ignored sites instead.']
  ])('%o refuses %j', (read, text, reason) => {
    expect(read(text).problem).toContain(reason);
  });

  it.each([
    [readAuthor, 'jane.doe', 'jane.doe'],
    [readSite, 'https://www.Reddit.com/r/robots', 'reddit.com'],
    [readWord, 'free money', 'free money'],
    [readWord, '#ad', '#ad'],
    [readWord, '🎉', '🎉'],
    [readLink, 'example.com/jane/?utm_source=share#top', 'https://example.com/jane'],
    [readLink, 'https://x.com/ada/status/7?s=20', 'https://x.com/ada/status/7']
  ])('%o takes %j as %j', (read, text, value) => {
    expect(read(text)).toEqual({ value });
  });

  it('hides posts that are there already, says how many, and brings them back', async () => {
    const { store } = await open({ posts: [{ text: 'a giveaway today' }, { text: 'no giveaways' }, { text: 'another giveaway', author: 'Ada Kim' }] });
    unfold('Words');
    await sees('Only whole words count: “art” does not hide “start”, and “turbine” does not hide “turbines”.');
    enter('Ignore a word or phrase', 'Giveaway');
    await sees('Ignoring “Giveaway”. 2 posts are hidden by that.', '1 · hides 2 posts');
    expect(store.view.all).toBe(1);
    expect(control('Ignore a word or phrase').value).toBe('');

    unfold('Authors');
    enter('Ignore an author', 'ada kim');
    await sees('Ignoring “ada kim”. None of your posts had to be hidden.', '1 · hides 1 post');

    click('Stop ignoring Giveaway');
    await sees('No longer ignoring “Giveaway”. 1 post is back.');
    expect(store.view.all).toBe(2);
    act(() => controls('Undo').at(-1).click());
    await until(() => expect(store.view.all).toBe(1));
  });

  it('finds a post by its link, whatever else was copied with it', async () => {
    const { store } = await open({ posts: [{ text: 'one', key: 'x:7', url: 'https://x.com/ada/status/7' }, { text: 'two', key: 'x:8', url: 'https://x.com/ada/status/8' }] });
    unfold('Links');
    enter('Ignore a link', 'x.com/ada/status/7/?utm_source=share');
    await sees('Ignoring “https://x.com/ada/status/7”. 1 post is hidden by that.');
    click('Undo');
    await until(() => expect(store.view.all).toBe(2));
    expect(store.settings.ignored.links).toEqual([]);
  });

  it('keeps a text it refuses, with the reason, also when the entry is there already', async () => {
    const { store } = await open({ changes: [{ type: 'ignore', list: 'links', value: 'https://example.com/jane' }] });
    unfold('Links');
    enter('Ignore a link', 'reddit');
    await sees('This is not a link.');
    expect(control('Ignore a link').value).toBe('reddit');
    expect(control('Ignore a link').getAttribute('aria-invalid')).toBe('true');
    enter('Ignore a link', 'http://example.com/jane/');
    await sees('Ignoring “http://example.com/jane”.');
    enter('Ignore a link', 'https://example.com/jane/?utm_source=share');
    await sees('“https://example.com/jane” is on this list already.');
    expect(store.settings.ignored.links).toHaveLength(2);
  });

  it('refuses a sign by itself, and lets go of one that an older version took', async () => {
    const { app, store } = await open();
    const older = { ...store.settings, ignored: { ...store.settings.ignored, words: ['crypto', '#'] } };
    app.useSettings(older);
    store.settings = older;
    act(() => store.changed());
    unfold('Words');
    click('Stop ignoring #');
    await sees('No longer ignoring “#”.');
    expect(store.settings.ignored.words).toEqual(['crypto']);
    enter('Ignore a word or phrase', '#');
    await sees('A word needs at least one letter, digit or emoji.');
    expect(control('Ignore a word or phrase').value).toBe('#');
    enter('Ignore a word or phrase', '🎉');
    await sees('Ignoring “🎉”.');
  });

  it('takes entries as fast as somebody types them, and keeps what was typed meanwhile', async () => {
    const { store } = await open();
    unfold('Words');
    enter('Ignore a word or phrase', 'first');
    enter('Ignore a word or phrase', 'second');
    type('Ignore a word or phrase', 'thi');
    await until(() => expect(store.settings.ignored.words).toEqual(['first', 'second']));
    await sees('Ignoring “second”.');
    expect(control('Ignore a word or phrase').value).toBe('thi');
  });

  it('shows a long list in parts, and finds an entry by what is typed', async () => {
    await open({ changes: Array.from({ length: 25 }, (_, i) => ({ type: 'ignore', list: 'words', value: `word ${i}` })) });
    unfold('Words');
    await sees('Show more of 25 entries', 'To find an entry of this list, type a part of it above.');
    expect(controls('Stop ignoring word 24')).toHaveLength(1);
    expect(controls('Stop ignoring word 1')).toHaveLength(0);
    type('Ignore a word or phrase', 'WORD 1');
    await until(() => expect(controls('Stop ignoring word 1')).toHaveLength(1));
    expect(controls('Stop ignoring word 24')).toHaveLength(0);
    type('Ignore a word or phrase', 'zebra');
    await sees('Nothing on this list contains “zebra”.');
    type('Ignore a word or phrase', '');
    await until(() => control('Show more of 25 entries'));
    click('Show more of 25 entries');
    await until(() => expect(controls('Stop ignoring word 0')).toHaveLength(1));
  });

  it('ignores a topic from a menu, and says when that hides nothing', async () => {
    const { store, change } = await open({ posts: [{ text: 'robots' }, { text: 'gardens' }], changes: [{ type: 'add-prompt', prompt: { id: 'p', text: 'robots', collects: true } }] });
    await store.command(MESSAGE.SET_TOPIC, { rows: [1, 2], topic: 't3' });
    await store.last;
    unfold('Topics');
    await sees('one that matches a prompt is still shown');
    choose('Ignore a topic', 'Politics');
    await sees('Ignoring “Politics”. 1 post is hidden by that.', '1 · hides 1 post');
    await change({ type: 'show-topic', topic: 't3', shown: false });
    await sees('hides nothing while it is switched off under Topic labels');
    click('Stop ignoring Politics');
    await until(() => expect(store.settings.ignored.topics).toEqual([]));
    await change(...TOPICS.map(({ id }) => ({ type: 'show-topic', topic: id, shown: false })));
    await until(() => expect(control('Ignore a topic').disabled).toBe(true));
  });
});

describe('topic labels', () => {
  it('has a named switch for each of the 25 labels', async () => {
    const { store } = await open();
    unfold('Topic labels');
    await sees('They never decide what is collected. To hide the posts of a topic, leave its label on and add it to “Topics” under “Ignored”.', '25 of 25 switched on');
    click('Weather');
    await until(() => expect(store.settings.hiddenTopics).toEqual(['t5']));
    await sees('24 of 25 switched on');
    expect(store.settings.ignored.topics).toEqual([]);
  });
});

describe('second opinions', () => {
  const settings = (secondOpinion = {}, others = {}) => ({ ...defaultSettings(), ...others, secondOpinion: { ...defaultSettings().secondOpinion, ...secondOpinion } });

  it('has different words for every state of Chrome’s model, and none promises what cannot happen', () => {
    const words = ['unsupported', 'off', 'downloadable', 'downloading', 'ready', 'failed'].map((state) => describeBrowserModel({ state, error: 'It did not answer.' }, settings()));
    expect(new Set(words).size).toBe(words.length);
    expect(words[0]).toBe('Not available in this browser or on this computer.');
    expect(words[5]).toContain('It did not answer.');
    expect(describeBrowserModel({ state: 'ready', error: '' }, settings({ cloud: 'jev' }))).toBe('Ready, but not asked as long as Jev is chosen below.');
    expect(describeBrowserModel({ state: 'ready', error: '' }, settings({}, { paused: true }))).toBe('Ready, but not asked while ScrollCollector is paused.');
    expect(words.join(' ')).not.toMatch(/\byet to|soon|will be ready/);
  });

  it('has different words for every state of the cloud service, and is only ready when something can be sent', () => {
    const describeState = (state, chosen = {}, others = {}) => describeService({ state, provider: 'openai', error: 'The key was refused.', usedToday: 3 }, settings({ cloud: 'openai', ...chosen }, others));
    const words = ['no-key', 'no-access', 'ready', 'paused', 'failed'].map((state) => describeState(state));
    words.push(describeService({ state: 'off', provider: 'none', error: '', usedToday: 0 }, settings()));
    expect(new Set(words).size).toBe(words.length);
    expect(words[0]).toBe('Nothing is sent, because there is no key for OpenAI.');
    expect(words[1]).toBe('Nothing is sent, because Chrome does not let ScrollCollector contact api.openai.com.');
    expect(words[3]).toBe('Nothing more is sent today: the 1,000 questions are used up. Possible matches collected until tomorrow are not asked about later either.');
    expect(describeState('paused', { perDay: 1 })).toContain('the 1 question is used up.');
    expect(words[4]).toContain('The key was refused.');
    expect(words.filter((sentence) => sentence.startsWith('Ready'))).toHaveLength(1);
    for (const state of ['ready', 'paused']) expect(describeState(state, { perDay: 0 })).toBe('Nothing is sent, because the limit is 0 questions a day.');
    expect(describeState('ready', {}, { paused: true })).toBe('Ready, but nothing is sent while ScrollCollector is paused.');
    expect(describeState('no-key', { cloud: 'jev' })).toBe('Checking…');
  });

  it('says in one sentence why nobody is asked, but only when a cloud service was meant to be', () => {
    /** Whatever Chrome's model does. */
    const status = (cloud) => /** @type {any} */ ({ browser: { state: 'failed', error: 'It has stopped working.' }, cloud: { state: 'ready', provider: 'openai', error: '', usedToday: 3, ...cloud } });
    const why = (cloud, chosen = {}) => whyNobodyIsAsked(status(cloud), settings({ cloud: 'openai', ...chosen }));
    expect(why({ state: 'no-key' })).toBe('Second opinions have stopped: there is no key for OpenAI.');
    expect(why({ state: 'no-access' })).toBe('Second opinions have stopped: Chrome does not let ScrollCollector contact api.openai.com.');
    expect(why({ state: 'paused' })).toBe('Second opinions have stopped for today: the 1,000 questions are used up.');
    for (const [error, reason] of [
      ['OpenAI refused the key. Enter a new one.', 'OpenAI refused the key.'],
      ['OpenAI does not offer you the model "gpt-5.4-nano". Choose another one.', 'OpenAI does not offer you the model "gpt-5.4-nano".'],
      ['Your OpenAI account has no credit left, or its limit is reached. Change that at OpenAI, then test it here.', 'your OpenAI account has no credit left, or its limit is reached.'],
      ['OpenAI did not answer within 10 seconds. It is tried again later.', 'OpenAI did not answer within 10 seconds.']
    ]) expect(why({ state: 'failed', error })).toBe(`The last second opinion failed: ${reason}`);

    expect(why({})).toBe('');
    expect(whyNobodyIsAsked(null, settings({ cloud: 'openai' }))).toBe(''); // the worker has not answered yet
    for (const state of ['no-key', 'no-access', 'paused', 'failed']) {
      expect(why({ state }, { cloud: 'jev' }), state).toBe(''); // still about the service of before
      expect(why({ state }, { cloud: 'none' }), state).toBe('');
      expect(why({ state }, { perDay: 0 }), state).toBe(''); // the person wants no questions
    }
    expect(why({ state: 'off', provider: 'none' }, { cloud: 'none' })).toBe('');
  });

  it('downloads Chrome’s model on a click, shows how far it is, and tells the worker', async () => {
    const { report, opinions } = await open();
    expect(controls("Chrome's built-in model")).toHaveLength(0); // nothing to switch where it does not exist
    report({ browser: { state: 'downloadable', error: '' } });
    await sees('Chrome downloads several GB once');
    const download = Promise.withResolvers();
    let progress = (/** @type {number} */ _share) => {};
    vi.mocked(startDownload).mockImplementation((_model, onProgress) => {
      progress = onProgress;
      return download.promise;
    });
    click('Download');
    expect(startDownload).toHaveBeenCalledTimes(1);
    progress(0.34);
    await sees('34 %');
    expect(opinions.sent).toEqual([{ type: MESSAGE.BROWSER_MODEL_CHANGED }]);
    download.resolve(undefined);
    report({ browser: { state: 'ready', error: '' } });
    await sees('Ready. It works on this computer; nothing is sent.');
    expect(seen()).not.toContain('34 %');
    expect(opinions.sent).toHaveLength(2);
  });

  it('follows a download that was started earlier, and says why one did not finish', async () => {
    vi.mocked(startDownload).mockRejectedValue(new Error('There is not enough space.'));
    const { report } = await open();
    report({ browser: { state: 'downloading', error: '' } });
    await sees('Chrome is downloading it.', 'There is not enough space.');
  });

  it('only looks again from time to time when Chrome would not show the progress', async () => {
    navigator.userActivation.isActive = false;
    const { report, opinions } = await open();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    act(() => report({ browser: { state: 'downloading', error: '' } }));
    vi.advanceTimersByTime(20_000);
    expect(opinions.sent).toEqual([{ type: MESSAGE.BROWSER_MODEL_CHANGED }, { type: MESSAGE.BROWSER_MODEL_CHANGED }]);
    expect(startDownload).not.toHaveBeenCalled();
    act(() => report({ browser: { state: 'ready', error: '' } }));
    vi.advanceTimersByTime(20_000);
    expect(opinions.sent).toHaveLength(2);
    expect(control("Test Chrome's built-in model")).toBeTruthy();
  });

  it('asks Chrome for exactly the address of a service when it is chosen, and gives it back with the next one', async () => {
    const { store, chrome } = await open();
    chrome.says = false;
    choose('Cloud service: None', 'OpenAI');
    expect(chrome.asked).toEqual([['https://api.openai.com/*']]);
    await sees('OpenAI was not chosen, because Chrome did not get your permission');
    expect(store.settings.secondOpinion.cloud).toBe('none');

    chrome.says = true;
    choose('Cloud service: None', 'OpenAI');
    await until(() => control('Cloud service: OpenAI'));
    expect(document.activeElement).toBe(control('Cloud service: OpenAI'));
    choose('Cloud service: OpenAI', 'Jev');
    await until(() => control('Cloud service: Jev'));
    expect(chrome.asked.at(-1)).toEqual(['https://api.typesafe.ai/*']);
    await until(() => expect(chrome.givenBack).toEqual([['https://api.openai.com/*']]));
    choose('Cloud service: Jev', 'None');
    await until(() => expect(chrome.givenBack).toHaveLength(2));
    expect(chrome.asked).toHaveLength(3);
  });

  it('keeps the access when the next service stands at the same address', async () => {
    const address = 'http://localhost:8080/v1';
    const { chrome, change } = await open({ changes: [{ type: 'set-second-opinion', value: { cloud: 'openai', openai: { address, model: 'one' }, jev: { address, model: 'two' } } }] });
    choose('Cloud service: OpenAI', 'Jev');
    await until(() => control('Cloud service: Jev'));
    await change({ type: 'set', name: 'theme', value: 'dark' }); // by now everything after the choice has happened
    expect(chrome.givenBack).toEqual([]);
  });

  const withOpenAI = (cloud = {}, others = {}) => ({
    changes: [{ type: 'set-second-opinion', value: { cloud: 'openai' } }],
    status: { cloud: { state: 'no-key', provider: 'openai', error: '', usedToday: 3, ...cloud }, ...others }
  });
  const savedKey = { keys: { openai: { set: true, ending: 'WXYZ' }, jev: { set: false, ending: '' } } };

  it('offers Allow when Chrome does not let it contact the service', async () => {
    const { chrome } = await open(withOpenAI({ state: 'no-access' }));
    await sees('Chrome does not let ScrollCollector contact api.openai.com.');
    click('Allow contacting OpenAI');
    expect(chrome.asked).toEqual([['https://api.openai.com/*']]);
  });

  it('never shows a key again once it is saved', async () => {
    const written = ['log', 'info', 'warn', 'error', 'debug'].map((name) => vi.spyOn(console, name));
    const { opinions, report, store } = await open(withOpenAI());
    await sees('Nothing is sent, because there is no key for OpenAI.', '3 questions asked today, tests included.');
    expect(control('OpenAI key').type).toBe('password');
    opinions.answer = async () => ({ ok: false, error: 'This does not look like a key.' });
    enter('OpenAI key', KEY);
    await sees('This does not look like a key.');
    expect(control('OpenAI key').value).toBe(KEY);

    opinions.answer = async () => ({ ok: true, keys: savedKey.keys });
    control('OpenAI key').form.requestSubmit();
    expect(opinions.sent.at(-1)).toEqual({ type: MESSAGE.SET_KEY, provider: 'openai', value: KEY });
    await sees('The OpenAI key is saved.');
    report(savedKey);
    await sees('A key for OpenAI is saved; it ends in WXYZ.');
    expect([...document.querySelectorAll('input')].map((box) => box.value)).not.toContain(KEY);
    expect(document.documentElement.outerHTML).not.toContain(KEY);
    expect(JSON.stringify([store.settings, store.status, store.notices])).not.toContain(KEY);
    expect(JSON.stringify(written.flatMap((spy) => spy.mock.calls))).not.toContain(KEY);

    click('Remove the OpenAI key');
    await sees('Remove the OpenAI key?');
    click('Remove');
    expect(opinions.sent.at(-1)).toEqual({ type: MESSAGE.SET_KEY, provider: 'openai', value: '' });
  });

  it('links to the page where a key is made', async () => {
    await open(withOpenAI());
    const { href, target, rel } = control('Get a key at platform.openai.com');
    expect({ href, target, rel }).toEqual({ href: 'https://platform.openai.com/api-keys', target: '_blank', rel: 'noreferrer' });
    choose('Cloud service: OpenAI', 'Jev');
    await until(() => expect(control('Get a key at console.typesafe.ai').href).toBe('https://console.typesafe.ai/keys'));
  });

  it('lets somebody remove a key of a service that is not chosen any more', async () => {
    const { opinions } = await open({ status: savedKey });
    await sees('No cloud service is asked.', 'A key for OpenAI is saved; it ends in WXYZ.');
    click('Remove the OpenAI key');
    click('Remove');
    expect(opinions.sent).toEqual([{ type: MESSAGE.SET_KEY, provider: 'openai', value: '' }]);
    await sees('The OpenAI key was removed.');
  });

  it('does not carry a half-typed key over to another service', async () => {
    await open(withOpenAI());
    type('OpenAI key', KEY);
    choose('Cloud service: OpenAI', 'Jev');
    await until(() => control('Jev key'));
    expect(control('Jev key').value).toBe('');
  });

  it('shows how long a test took or why it failed, until anything changes', async () => {
    const { opinions, change, report } = await open(withOpenAI({ state: 'ready' }, savedKey));
    const answer = Promise.withResolvers();
    opinions.answer = () => answer.promise;
    click('Test OpenAI');
    click('Test OpenAI');
    await sees('Waiting for an answer…');
    answer.resolve({ ok: true, milliseconds: 840 });
    await sees('It works. OpenAI answered in 0.8 seconds.');
    expect(opinions.sent).toEqual([{ type: MESSAGE.TEST_PROVIDER, provider: 'openai' }]);

    await change({ type: 'set-second-opinion', value: { perDay: 20 } });
    await until(() => expect(seen()).not.toContain('It works.'));
    opinions.answer = async () => ({ ok: false, error: 'OpenAI does not accept this key.' });
    click('Test OpenAI');
    await sees('OpenAI does not accept this key.');
    report({ keys: { ...savedKey.keys, openai: { set: true, ending: 'ABCD' } } });
    await until(() => expect(seen()).not.toContain('OpenAI does not accept this key.'));
  });

  const cloud = (state, error = '') => ({ cloud: { state, provider: 'openai', error, usedToday: 4 } });
  const times = (text) => seen().split(text).length - 1;

  it.each([
    ['OpenAI', withOpenAI({ state: 'ready' }, savedKey), cloud],
    ["Chrome's built-in model", { status: { browser: { state: 'ready', error: '' } } }, (state, error = '') => ({ browser: { state, error } })]
  ])('says only once why a test of %s failed, whoever fails again', async (name, start, state) => {
    const { opinions, report } = await open(start);
    for (const [error, rest] of [[`${name} could not be reached. Look at it.`, ''], [`${name} has trouble at the moment.`, ' It is tried again later.']]) {
      const answers = [Promise.withResolvers(), Promise.withResolvers()];
      opinions.answer = () => answers[0].promise;
      click(`Test ${name}`);
      answers[0].resolve({ ok: false, error });
      await sees(error);
      expect(times(error)).toBe(1);
      report(state('failed', error + rest)); // the worker says it a moment later
      await sees(`The last question was not answered. ${error}${rest}`, 'The test failed.');
      expect(times(error)).toBe(1);

      // The same again: the state does not change, but the person sees that something has happened.
      opinions.answer = () => answers[1].promise;
      click(`Test ${name}`);
      await sees('Waiting for an answer…');
      expect(seen()).not.toContain('The test failed.');
      answers[1].resolve({ ok: false, error });
      await sees('The test failed.');
      expect(times(error)).toBe(1);

      // A question has been answered since.
      report(state('ready'));
      await until(() => expect(seen()).not.toContain('The test failed.'));
      expect(times(error)).toBe(0);
    }
  });

  it('forgets that a service worked as soon as it fails', async () => {
    const { opinions, report } = await open(withOpenAI({ state: 'failed', error: 'OpenAI refused the key. Enter a new one.' }, savedKey));
    opinions.answer = async () => ({ ok: true, milliseconds: 840 });
    click('Test OpenAI');
    await sees('It works. OpenAI answered in 0.8 seconds.');
    report(cloud('ready')); // the worker says it a moment later
    await sees('Ready. OpenAI is asked about new possible matches.', 'It works.');
    report(cloud('failed', 'OpenAI has trouble at the moment. It is tried again later.'));
    await sees('OpenAI has trouble at the moment.');
    await until(() => expect(seen()).not.toContain('It works.'));
    report(cloud('ready'));
    await sees('Ready. OpenAI is asked about new possible matches.');
    expect(seen()).not.toContain('It works.');

    // The same when Chrome does not let it be contacted any more.
    click('Test OpenAI');
    await sees('It works.');
    report(cloud('no-access'));
    await until(() => expect(seen()).not.toContain('It works.'));
    opinions.answer = async () => ({ ok: false, error: 'Allow Chrome to contact this service first.' });
    click('Test OpenAI');
    await sees('Allow Chrome to contact this service first.');
    report(cloud('ready'));
    await until(() => expect(seen()).not.toContain('Allow Chrome to contact this service first.'));
  });

  it.each([true, false])('keeps the result of the test that was the last question of the day (it works: %s)', async (ok) => {
    const error = 'OpenAI refused the key. Enter a new one.';
    const { opinions, report } = await open(withOpenAI({ state: 'failed', error }, savedKey));
    opinions.answer = async () => (ok ? { ok, milliseconds: 840 } : { ok, error });
    click('Test OpenAI');
    await sees(ok ? 'It works.' : 'The test failed.');
    report(cloud('paused'));
    await sees('Nothing more is sent today', ok ? 'It works. OpenAI answered in 0.8 seconds.' : error);
    expect(times(error)).toBe(ok ? 0 : 1);
  });

  it('gives the reason itself where the state does not: a service that is not asked can be tested too', async () => {
    const { opinions, report } = await open(withOpenAI({ state: 'ready' }, savedKey));
    report({ browser: { state: 'ready', error: '' } });
    await sees('Ready, but not asked as long as OpenAI is chosen below.');
    opinions.answer = async () => ({ ok: false, error: "Chrome's built-in model could not be started. Restarting Chrome may help." });
    click("Test Chrome's built-in model");
    await sees('could not be started. Restarting Chrome may help.');
    report(cloud('failed', 'OpenAI refused the key. Enter a new one.'));
    await sees('OpenAI refused the key.', 'could not be started. Restarting Chrome may help.');
    expect(seen()).not.toContain('The test failed.');
  });

  it('checks the limit, the address and the model before they are saved', async () => {
    const { store, chrome } = await open(withOpenAI());
    const opinion = () => store.settings.secondOpinion;
    for (const wrong of ['', 'many', '-1', '1.5', '100001']) {
      enter('Most questions a day', wrong);
      await sees('Type a whole number from 0 to 100,000.');
      expect(control('Most questions a day').value).toBe(wrong);
    }
    enter('Most questions a day', '2,000');
    await until(() => expect(opinion().perDay).toBe(2000));
    await until(() => expect(control('Most questions a day').value).toBe('2000'));

    unfold('More');
    enter('Address', 'http://example.com/v1');
    await sees('The address has to begin with https://');
    expect(chrome.asked).toEqual([]);
    chrome.says = false;
    enter('Address', 'http://localhost:8080/v1/');
    await sees('The address was not changed');
    expect(opinion().openai.address).toBe('https://api.openai.com/v1');
    chrome.says = true;
    control('Address').form.requestSubmit();
    await until(() => expect(opinion().openai.address).toBe('http://localhost:8080/v1'));
    expect(chrome.asked.at(-1)).toEqual(['http://localhost/*']);
    await until(() => expect(chrome.givenBack).toEqual([['https://api.openai.com/*']]));

    enter('Model', 'another-model');
    await until(() => expect(opinion().openai).toEqual({ address: 'http://localhost:8080/v1', model: 'another-model' }));
    enter('Model', '');
    await until(() => expect(opinion().openai.model).toBe(defaultSettings().secondOpinion.openai.model));
    await until(() => expect(control('Model').value).toBe(opinion().openai.model));
    click("Also send the author's name");
    await until(() => expect(opinion().sendAuthor).toBe(true));
  });
});

describe('your data', () => {
  it('names the number of posts and favourites before it erases them, and offers a copy first', async () => {
    const { store, show } = await open({ posts: [{ text: 'one' }, { text: 'two' }, { text: 'three' }], changes: [{ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }] });
    await store.command(MESSAGE.SET_FAVOURITE, { rows: [2], favourite: true });
    await sees('3 posts of at most 10,000, about 34 MB on this computer.', 'then the oldest');
    click('Export a copy');
    expect(show).toHaveBeenCalledWith('export');

    click('Erase everything');
    await sees('Erase 3 posts?', 'Your 1 favourite is among them.', 'Your prompts, your settings and any saved key stay.', 'This cannot be undone.');
    click('Cancel');
    expect(store.posts).toHaveLength(3);
    click('Erase everything');
    [...document.querySelectorAll('dialog button')].at(-1).click();
    await sees('All posts were erased.', '0 posts of at most 10,000');
    expect(store.settings.prompts).toHaveLength(1);
    expect(seen()).not.toContain('last version');
  });

  it('says how long possible matches stay, and how many', async () => {
    const { offer } = await open({ changes: [{ type: 'add-prompt', prompt: { id: 'p', text: 'robots' } }] });
    await offer({ text: 'robots' });
    await sees('1 post of at most 10,000');
    expect(seen()).not.toContain('stored besides');
    await offer({ text: 'nearly robots' });
    await sees('1 post of at most 10,000', '1 possible match or remembered post is stored besides: the newest 2,000 at most, for up to 14 days.');
  });

  it('says that the list of the last version is still there, and erases it with the rest', async () => {
    const { store } = await open({ stored: { configuration: {}, stack: [{ id: 'a', postKey: 'x:1', timestamp: Date.now(), sourcePlatform: 'x', sourceUrl: 'https://x.com/a/status/1', textSnippet: 'an old post about robots' }] } });
    await sees('1 post of at most 10,000', 'The list of the last version is kept too, for 30 days after the update');
    click('Erase everything');
    await sees('second opinions go too, and so does the list of the last version. Your prompts');
    [...document.querySelectorAll('dialog button')].at(-1).click();
    await sees('0 posts of at most 10,000');
    await until(() => expect(seen()).not.toContain('last version'));
    expect(await store.browser.storage.local.get('stack')).toEqual({});
  });
});

describe('colours', () => {
  it('can follow the system again after somebody chose others, and show what the button in the header chose', async () => {
    const { store, change } = await open();
    choose('Colours: Like the system', 'Dark');
    await until(() => control('Colours: Dark'));
    expect(store.settings.theme).toBe('dark');
    await change({ type: 'set', name: 'theme', value: 'light' });
    await until(() => control('Colours: Light'));
    choose('Colours: Light', 'Like the system');
    await until(() => control('Colours: Like the system'));
    expect(store.settings.theme).toBe('system');
  });
});

describe('about and keyboard', () => {
  it('names version, maker, licence and contact, and never calls it open source', async () => {
    await open();
    await sees('ScrollCollector 1.2.3, made by Fauzul Chowdhury', 'It never reads what you type.');
    expect(control('PolyForm Noncommercial 1.0.0').href).toBe('https://polyformproject.org/licenses/noncommercial/1.0.0');
    expect(control('hi@fauzul.com').href).toBe('mailto:hi@fauzul.com');
    expect(control('Source code').href).toBe('https://github.com/fauzulkc/ScrollCollector');
    expect(seen()).not.toMatch(/open.?source/i);
    unfold('Keyboard');
    await sees('Mark or unmark a favourite', 'Go to the search box', 'Undo, while a message offers it');
  });
});

describe('while somebody works on the page', () => {
  it('keeps the focus and typed text when the worker reports a change', async () => {
    const { change, offer } = await open(/** @type {any} */ ({ changes: [{ type: 'set-second-opinion', value: { cloud: 'openai' } }] }));
    unfold('Words');
    unfold('More');
    const boxes = { 'Add a site': 'exam', 'Ignore a word or phrase': 'give', 'OpenAI key': 'inv', 'Most questions a day': '12', Address: 'https://', Model: 'gpt' };
    for (const [name, text] of Object.entries(boxes)) type(name, text);
    const focused = control('Model');
    await change({ type: 'set', name: 'collectAds', value: true });
    await offer({ text: 'something new' });
    await until(() => expect(control('Promoted posts').getAttribute('aria-checked')).toBe('true'));
    expect(Object.fromEntries(Object.keys(boxes).map((name) => [name, control(name).value]))).toEqual(boxes);
    expect(document.activeElement).toBe(focused);
  });

  it('moves the focus to the next entry when one is removed, and to the box after the last', async () => {
    await open({ changes: ['first', 'second'].map((value) => ({ type: 'ignore', list: 'words', value })) });
    unfold('Words');
    await until(() => control('Stop ignoring second'));
    control('Stop ignoring second').focus();
    click('Stop ignoring second');
    await until(() => expect(document.activeElement).toBe(control('Stop ignoring first')));
    click('Stop ignoring first');
    await until(() => expect(document.activeElement.form).toBe(control('Ignore a word or phrase').form));
  });
});
