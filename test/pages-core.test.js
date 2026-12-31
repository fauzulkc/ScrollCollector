// @vitest-environment happy-dom
/**
 * How the page reader takes words out of a page (content/text.js), when it sends them (content/watcher.js), and what
 * it takes from Hacker News, Medium and GitHub. The pages, and the posts a person finds on them, are in fixtures/pages.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { siteFor } from '../content/sites/index.js';
import { textOf } from '../content/text.js';
import { watch as watchPage } from '../content/watcher.js';
import { identityOfUrl } from '../lib/identity.js';
import { MESSAGE } from '../lib/messages.js';
import { GITHUB, HACKER_NEWS, MEDIUM } from './fixtures/pages/expected.js';

/** Fields as sites and their editors build them. */
const FIELDS = [
  '<div contenteditable="true" role="textbox"><p dir="auto"><span>DRAFT</span></p></div>',
  '<div class="editor" contenteditable=""><p>DRAFT</p></div>',
  '<div contenteditable="plaintext-only">DRAFT</div>',
  '<textarea>DRAFT</textarea>',
  '<input value="DRAFT">',
  '<div role="textbox"><span>DRAFT</span></div>',
  '<div role="combobox"><span>DRAFT</span></div>',
  '<div class="CodeMirror"><pre>DRAFT</pre></div>',
  '<select><option>DRAFT</option></select>',
  '<form><label>DRAFT</label></form>'
];

describe('the words of a post are those a person sees', () => {
  test.each([
    ['lines stay lines', 'One<br>two<div>three</div>four', 'One\ntwo\nthree\nfour'],
    ['paragraphs stay apart, however many empty ones are between them', '<p>One</p><p></p><p><br></p><p>two</p>', 'One\n\ntwo'],
    ['a word in two colours stays one word', 'un<b>believ</b><i>able</i>', 'unbelievable'],
    ['spaces are where the screen has them', '  One <b> two</b>\n   three ', 'One two three'],
    ['also those that are only a margin', '<span>One</span><span style="margin-left: 4px">two</span>', 'One two'],
    ['the entries of a list in one line stay apart, although only their style shows a dot between them', '<ul><li style="display: inline">flour</li><li style="display: inline">water</li></ul>', 'flour water'],
    ['code keeps its lines', '<pre style="white-space: pre">one()\ntwo()</pre>', 'one()\ntwo()'],
    ['an emoji that is a picture is a character, a photo is not', 'Soup <img alt="🍲"> today<img alt="A bowl of soup">', 'Soup 🍲 today'],
    ['words for screen readers are not doubled', '<span aria-hidden="true">#soup</span><span style="position: absolute; width: 1px; height: 1px; overflow: hidden">hashtag soup</span>', '#soup'],
    ['nor are those that are hidden', 'Soup<span style="display: none"> salad</span><span hidden> bread</span>', 'Soup'],
    ['of a box that is folded up there is only its headline', 'Soup<details><summary>How?</summary>With salt<p>and pepper</p><summary>and time</summary></details>', 'Soup\nHow?'],
    ['and everything when it is open', 'Soup<details open><summary>How?</summary>With salt<p>and pepper</p></details>', 'Soup\nHow?\nWith salt\n\nand pepper'],
    ['nothing is read that is transparent', 'Soup<p style="opacity: 0">salad <b>and bread</b></p>', 'Soup'],
    ['or cut out of the page', `Soup${['inset(50%)', 'inset(0px 100% 0px 0px)', 'inset(60% 0px 40%)', 'circle(0px)', 'polygon(0px 0px, 0px 0px, 0px 0px)'].map((shape) => `<p style="clip-path: ${shape}">salad</p>`).join('')}<p style="position: absolute; clip: rect(1px, 1px, 1px, 1px)">bread</p>`, 'Soup'],
    ['but what only has another shape is', '<p style="clip-path: inset(10% 20px round 4px)">Soup</p><p style="clip-path: polygon(0px 0px, 100% 0px, 50% 100%)">salad</p><p style="clip: rect(1px, 1px, 1px, 1px); left: -9999px">bread</p>', 'Soup\n\nsalad\n\nbread'],
    ['buttons and counters are not text', 'Soup<button>Like</button><div role="button">12 replies</div><svg><title>Share</title></svg>', 'Soup'],
    ['but a card with a headline is, although it can be pressed', '<div role="button"><h3>Soup</h3><p>With rye bread</p></div>', 'Soup\n\nWith rye bread'],
    ['nor is "see more"', 'Soup<span>…see more</span><a>Show less</a><a>(more)</a><p>Read more recipes</p>', 'Soup\n\nRead more recipes']
  ])('%s', (_, html, text) => {
    document.body.innerHTML = `<div id="post">${html}</div>`;
    expect(textOf(document.querySelector('#post'))).toBe(text);
  });

  test.each(FIELDS)('nothing that somebody is typing is read: %s', (field) => {
    document.body.innerHTML = `<div id="post"><p>Soup</p>${field}</div>`;
    expect(textOf(document.querySelector('#post'))).toBe('Soup');
    document.body.innerHTML = field.startsWith('<form>') ? '' : field;
    for (const part of document.body.querySelectorAll('*')) expect(textOf(part)).toBe('');
  });
});

describe('Hacker News, Medium and GitHub', () => {
  const PAGES = [...HACKER_NEWS, ...MEDIUM, ...GITHUB];
  const names = PAGES.map(({ file }) => file.replace('.html', ''));

  /** @param {string} address @param {string} html */
  function open(address, html) {
    window.happyDOM.setURL(address);
    document.documentElement.innerHTML = html;
    return siteFor(location.hostname);
  }

  /** @param {string} name @param {(html: string) => string} [change]   how the page differs for this visitor */
  function openFixture(name, change = (html) => html) {
    const { file, address, posts } = PAGES.find((page) => page.file === `${name}.html`);
    return { site: open(address, change(fs.readFileSync(`${import.meta.dirname}/fixtures/pages/${file}`, 'utf8'))), posts };
  }

  /** @param {import('../content/site.js').PageSite} site */
  const read = (site) => Array.from(document.querySelectorAll(site.posts), (post) => site.read(post, location)).filter((post) => post !== null);

  test.each(names)('%s: every post with its author and its address, and nothing else', (name) => {
    const { site, posts } = openFixture(name);
    expect(read(site).map(({ image, ...post }) => post)).toEqual(posts.map((post) => ({ ...post, key: identityOfUrl(post.url)?.key, ad: false })));
  });

  test.each(names)('%s: a half-written comment changes nothing', (name) => {
    const { site, posts } = openFixture(name);
    document.querySelectorAll('h1, h2, h3, p, li, .comment, .athing td').forEach((part, i) => part.insertAdjacentHTML('beforeend', FIELDS[i % FIELDS.length]));
    expect(read(site)).toMatchObject(posts);
  });

  test('the other sites of GitHub hold no repositories', () => {
    expect(siteFor('github.com').hosts).toEqual(['github.com']);
    expect(siteFor('github.blog').hosts).toEqual([]);
    expect(siteFor('blog.github.com').hosts).toEqual([]);
  });

  describe('GitHub: only what everybody can read, and only in the words of its author', () => {
    const OF_A_REPOSITORY = ['github-repository', 'github-issues', 'github-issue', 'github-pull', 'github-discussion', 'github-release', 'github-releases'];
    const label = (/** @type {string} */ words) => `<span class="Label Label--secondary v-align-middle mr-1">${words}</span>`;
    const isPublic = (/** @type {boolean} */ isIt) => (/** @type {string} */ html) => html.replace('<head>', `<head><meta name="octolytics-dimension-repository_nwo" content="moonpull/tide-tables"><meta name="octolytics-dimension-repository_public" content="${isIt}">`);
    const isLabelled = (/** @type {string} */ words) => (/** @type {string} */ html) => html.replace('<main', `<header><a href="/moonpull/tide-tables">tide-tables</a>${label(words)}</header><main`);
    const isSignedIn = (/** @type {string} */ html) => html.replace('<head>', '<head><meta name="user-login" content="larkspur-dev">').replace('<body', '<body class="logged-in"');

    test.each(OF_A_REPOSITORY)('%s: nothing of a private repository', (name) => {
      for (const change of [isPublic(false), isLabelled('Private'), isLabelled('Internal'), isLabelled('Private archive')]) expect(read(openFixture(name, change).site)).toEqual([]);
      for (const change of [isPublic(true), isLabelled('Public'), isLabelled('Public archive')]) expect(read(openFixture(name, change).site)).toMatchObject(openFixture(name).posts);
    });

    test.each(OF_A_REPOSITORY.slice(1))('%s: with an account, only when the page says that everybody can read it', (name) => {
      const { site, posts } = openFixture(name, (html) => isSignedIn(isPublic(true)(html)));
      expect(read(site)).toMatchObject(posts);
      expect(read(openFixture(name, isSignedIn).site)).toEqual([]);
      const isOfAnother = (/** @type {string} */ html) => isPublic(true)(html).replace('content="moonpull/tide-tables"', 'content="moonpull/moon-tables"');
      expect(read(openFixture(name, (html) => isSignedIn(isOfAnother(html))).site)).toEqual([]);
    });

    test('a list of many repositories: not the private ones, and with an account no issues, because nothing says whose they are', () => {
      const [repository] = GITHUB.find(({ file }) => file === 'github-search.html').posts;
      expect(read(openFixture('github-search', isSignedIn).site)).toMatchObject([repository]);
      const mark = (/** @type {string} */ sign) => (/** @type {string} */ html) => html.replace('</div></h3>\n  <div class="Content__h"><span class="search-match">Predicts', `${sign}$&`);
      for (const sign of [label('Private'), '<span class="label__v prc-Label-Label-qG">Private</span>', '<svg class="octicon octicon-lock"></svg>']) {
        expect(read(openFixture('github-search', (html) => isSignedIn(mark(sign)(html))).site), sign).toEqual([]);
      }
      expect(read(openFixture('github-search', (html) => isSignedIn(mark(label('Public archive'))(html))).site)).toMatchObject([repository]);
    });

    test('no release that is still a draft, in the list or on its own page', () => {
      const draft = `<section id="release-draft" aria-labelledby="hd-0"><h2 class="sr-only" id="hd-0">3.0.0</h2><div class="Box"><div class="Box-body"><div class="d-flex"><span class="f1 text-bold d-inline"><a href="/moonpull/tide-tables/releases/tag/untagged-9c0ffee0a1b2c3d4e5f6" class="Link--primary Link">3.0.0: DRAFT</a></span><span class="Label Label--warning Label--large">Draft</span></div>
        <div class="markdown-body my-3"><p>DRAFT We are selling the project.</p></div></div></div></section>`;
      const { site, posts } = openFixture('github-releases', (html) => html.replace('<section id="release-v2.1.0"', `${draft}$&`));
      expect(read(site)).toMatchObject(posts);
      const { origin } = new URL(posts[0].url);
      const own = document.querySelector('#release-draft').innerHTML.replace(/<a [^>]*>(.*?)<\/a>/, '<h1 class="d-inline">$1</h1>');
      for (const address of ['untagged-9c0ffee0a1b2c3d4e5f6', 'v3.0.0']) expect(read(open(`${origin}/moonpull/tide-tables/releases/tag/${address}`, `<main>${own}</main>`)), address).toEqual([]);
    });

    test.each([
      ['github-issue', '[data-testid="issue-body-viewer"]'],
      ['github-pull', '[id^="pullrequest-"] .edit-comment-hide'],
      ['github-discussion', '[id^="discussion-"] .edit-comment-hide:has(.markdown-body)']
    ])('%s: while somebody changes it there is no post, whoever has answered it', (name, own) => {
      const PREVIEW = '<div class="comment-body markdown-body js-preview-body"><p>DRAFT that nobody may see</p></div>';
      for (const editor of ['<fieldset><textarea>DRAFT</textarea></fieldset>', `<form><textarea>DRAFT</textarea>${PREVIEW}</form>`]) {
        const { site, posts } = openFixture(name);
        expect(read(site)).toMatchObject(posts);
        const body = document.querySelector(own);
        body.insertAdjacentHTML('afterend', editor);
        body.style.display = 'none';
        expect(read(site)).toEqual([]);
        body.remove();
        expect(read(site)).toEqual([]);
      }
    });

    test('a headline in the words of a post is not its title', () => {
      const { site } = openFixture('github-issue', (html) => html.replace('<p dir="auto">Since', '<h1>Not the title</h1><p dir="auto">Since'));
      document.querySelector('[data-testid="issue-header"]').innerHTML = '<input value="High tide is two hours late">';
      expect(read(site)).toEqual([]);
    });
  });

  test('pictures: the one of a repository and the one of a story, not those of their authors', () => {
    const pictures = (/** @type {string} */ name) => read(openFixture(name).site).map(({ image }) => image);
    expect(pictures('github-topic')).toEqual(['https://repository-images.githubusercontent.com/700001/cover', '']);
    expect(pictures('medium')).toEqual(['https://miro.medium.com/v2/resize:fill:320:214/1*shirts.png', '']);
  });

  test.each([
    ['https://news.ycombinator.com/', (/** @type {number} */ number) => `item?id=${number}`],
    ['https://github.com/trending', (/** @type {number} */ number) => `/tidewright/kelp-${number}`],
    ['https://medium.com/', (/** @type {number} */ number) => `/@ines.varga/a-story-${number}a1b2c3`]
  ])('%s: a page full of posts that cannot be read is trouble, a page with a few links is not', (address, linkTo) => {
    const page = (/** @type {number} */ count) => `<main>${Array.from({ length: count }, (_, i) => `<section><a href="${linkTo(i + 100000)}">A new layout</a></section>`).join('')}</main>`;
    const site = open(address, page(12));
    expect(read(site)).toEqual([]);
    expect(site.looksFull(document)).toBe(true);
    document.documentElement.innerHTML = page(2);
    expect(site.looksFull(document)).toBe(false);
  });
});

describe('when a post is sent', () => {
  /** @type {{ type: string, posts?: import('../lib/messages.js').PagePost[] }[]} */
  let messages;
  /** What the worker says to a post. @type {(post: import('../lib/messages.js').PagePost) => string} */
  let answer;
  /** Parts of the page that are in the window. @type {Set<Element>} */
  let inWindow;
  /** @type {Set<FakeIntersectionObserver>} */
  let observers;
  /** @type {((message: object) => void)[]} */
  let listeners;

  class FakeIntersectionObserver {
    /** @param {IntersectionObserverCallback} callback */
    constructor(callback) {
      this.callback = callback;
      this.observed = new Set();
      observers.add(this);
    }

    /** @param {Element} element */
    observe(element) {
      this.observed.add(element);
      if (inWindow.has(element)) setTimeout(() => this.report(element));
    }

    unobserve(element) {
      this.observed.delete(element);
    }

    disconnect() {
      this.observed.clear();
    }

    /** @param {Element} element */
    report(element) {
      const isIntersecting = inWindow.has(element);
      if (this.observed.has(element)) this.callback([{ target: element, isIntersecting, intersectionRatio: Number(isIntersecting) }]);
    }
  }

  /** A site with one kind of post. @type {import('../content/site.js').PageSite} */
  const site = {
    hosts: ['feed.example'],
    posts: '.post',
    read(post) {
      const text = textOf(post.querySelector('p'));
      const address = post.querySelector('a')?.getAttribute('href') ?? '';
      return text ? { key: address ? `u:${address}` : `t:${text}`, url: address, author: textOf(post.querySelector('b')), authorUrl: '', text, ad: false, image: '' } : null;
    },
    looksFull: (root) => root.querySelectorAll('.post').length > 1
  };

  beforeEach(() => {
    vi.useFakeTimers();
    messages = [];
    answer = () => 'collected';
    inWindow = new Set();
    observers = new Set();
    listeners = [];
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'scrollcollector',
        onMessage: { addListener: (listener) => listeners.push(listener) },
        async sendMessage(message) {
          messages.push(structuredClone(message));
          return { ok: true, enabled: true, results: message.posts?.map(answer) };
        }
      }
    });
    window.happyDOM.setURL('https://feed.example/');
    document.documentElement.innerHTML = '<main></main>';
  });

  /** Ends the copies of the reader that are still there. @type {(() => void)[]} */
  const ends = [];
  const watch = (/** @type {import('../content/site.js').PageSite} */ site) => ends.push(watchPage(site));

  afterEach(() => {
    hide(false);
    for (const end of ends.splice(0)) end();
    globalThis[Symbol.for('stops the page reader')]?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** @param {boolean} isHidden */
  function hide(isHidden) {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  /** @param {number} milliseconds */
  const wait = (milliseconds) => vi.advanceTimersByTimeAsync(milliseconds);
  const sent = () => messages.flatMap(({ posts = [] }) => posts.map(({ text }) => text));

  /** Adds a post to the page. @param {string} text @param {{ author?: string, address?: string }} [parts] */
  function add(text, { author = 'Ada', address = `https://feed.example/${text.split(' ')[0]}` } = {}) {
    document.querySelector('main').insertAdjacentHTML('beforeend', `<div class="post"><b>${author}</b> ${address && `<a href="${address}">3 h</a>`}<p>${text}</p></div>`);
    return document.querySelector('main').lastElementChild;
  }

  /** What is in the window after scrolling. @param {...Element} posts */
  function scrollTo(...posts) {
    const all = new Set([...inWindow, ...posts]);
    inWindow = new Set(posts);
    for (const observer of observers) for (const post of all) observer.report(post);
  }

  /** @param {object} state */
  const settingsChanged = (state) => listeners.forEach((listener) => listener({ type: MESSAGE.PAGE_STATE, enabled: true, offerAgain: false, ...state }));

  test('when a person has seen it, not when it is in the page', async () => {
    const [first, second] = [add('one'), add('two')];
    watch(site);
    scrollTo(first);
    await wait(1000);
    expect(sent()).toEqual(['one']);
    scrollTo(second);
    await wait(1000);
    expect(sent()).toEqual(['one', 'two']);
  });

  test('once it can be seen, when the page lets it appear slowly', async () => {
    const [whole, half] = [add('one'), add('two <i style="opacity: 0">and all that follows a moment later</i>')];
    whole.style.opacity = '0';
    watch(site);
    scrollTo(whole, half);
    await wait(3000);
    expect(sent()).toEqual(['two']);
    whole.style.opacity = '0.2';
    half.querySelector('i').style.opacity = '0.2';
    await wait(5000);
    expect(sent()).toEqual(['two', 'one', 'two and all that follows a moment later']);
    await wait(60_000);
    expect(sent()).toHaveLength(3);
  });

  test('one that stays transparent is looked at every eight seconds, and not at all when it is out of the window', async () => {
    const post = add('one <i style="opacity: 0">and more</i>');
    const read = vi.fn(site.read);
    watch({ ...site, read });
    scrollTo(post);
    await wait(15_000);
    read.mockClear();
    await wait(80_000);
    expect(read).toHaveBeenCalledTimes(10);
    inWindow.clear();
    await wait(10_000);
    read.mockClear();
    await wait(80_000);
    expect(read).not.toHaveBeenCalled();
    scrollTo(post);
    await wait(1000);
    expect(read).toHaveBeenCalled();
    expect(sent()).toEqual(['one']);
  });

  test('and when its words can be seen only while the mouse is over it, or a key has moved there', async () => {
    const posts = [add('one'), add('two'), add('three')];
    const words = posts.map((post) => post.querySelector('p'));
    for (const part of words) part.style.opacity = '0';
    watch(site);
    scrollTo(...posts);
    await wait(61_000);
    for (const [i, type] of ['pointerover', 'focusin'].entries()) {
      words[i].style.opacity = '1';
      words[i].dispatchEvent(new Event(type, { bubbles: true }));
      await wait(1000);
      words[i].style.opacity = '0';
    }
    expect(sent()).toEqual(['one', 'two']);
  });

  test('although it left the page right after it was seen', async () => {
    watch(site);
    await wait(100);
    const post = add('one');
    await wait(100);
    scrollTo(post);
    post.remove();
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('not from a hidden tab, but once the tab is shown', async () => {
    hide(true);
    watch(site);
    scrollTo(add('one'));
    await wait(10_000);
    expect(sent()).toEqual([]);
    hide(false);
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('once, whether it is read again, shown somewhere else or scrolled to again', async () => {
    const post = add('one');
    watch(site);
    scrollTo(post);
    await wait(1000);
    post.querySelector('b').textContent = 'Ada Lovelace';
    await wait(1000);
    scrollTo(post, add('one'));
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('again with the whole text, when the page showed only its beginning at first', async () => {
    const post = add('A long story about a gate …', { address: '' });
    watch(site);
    scrollTo(post);
    await wait(1000);
    post.querySelector('p').textContent = 'A long story about a gate that nobody had opened for years.';
    await wait(1000);
    expect(sent()).toEqual(['A long story about a gate …', 'A long story about a gate that nobody had opened for years.']);
    const [first, second] = messages.flatMap(({ posts = [] }) => posts);
    expect(second.key).toBe(first.key);
  });

  test('again when the page says who wrote it only later', async () => {
    const post = add('one', { author: '' });
    watch(site);
    scrollTo(post);
    await wait(1000);
    post.querySelector('b').textContent = 'Ada';
    await wait(1000);
    expect(messages.flatMap(({ posts = [] }) => posts.map(({ author }) => author))).toEqual(['', 'Ada']);
  });

  test('an element that shows another post later has another post', async () => {
    const card = add('one');
    watch(site);
    scrollTo(card);
    await wait(1000);
    card.innerHTML = '<b>Ben</b> <a href="https://feed.example/two">1 h</a><p>two</p>';
    await wait(1000);
    expect(messages.flatMap(({ posts = [] }) => posts)).toMatchObject([{ author: 'Ada', text: 'one' }, { author: 'Ben', text: 'two' }]);
  });

  test('at the latest a tenth of a second after a change its words are taken, however often the page changes', async () => {
    const clock = document.body.appendChild(document.createElement('time'));
    watch(site);
    await wait(500);
    const ticking = setInterval(() => (clock.textContent = String(Date.now())), 20);
    const post = add('one');
    await wait(100);
    scrollTo(post);
    post.remove();
    await wait(300);
    clearInterval(ticking);
    expect(sent()).toEqual(['one']);
  });

  test('also while the page never stops adding things', async () => {
    let clock = 0;
    vi.stubGlobal('performance', { now: () => clock });
    const post = add('one');
    watch({
      ...site,
      // Every look takes its time, and there are two more parts to look at when it is over.
      find(part) {
        clock += 10;
        document.body.append(document.createElement('i'), document.createElement('i'));
        return part.querySelectorAll('.post');
      }
    });
    scrollTo(post);
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('at most eight in one message', async () => {
    const posts = Array.from({ length: 20 }, (_, i) => add(`post${i}`));
    watch(site);
    scrollTo(...posts);
    await wait(1000);
    expect(messages.filter(({ type }) => type === MESSAGE.POSTS).map(({ posts }) => posts?.length)).toEqual([8, 8, 4]);
  });

  test('again after 5 seconds, 30 seconds and every 2 minutes, while it cannot be taken', async () => {
    answer = () => 'retry';
    const post = add('one');
    watch(site);
    scrollTo(post);
    await wait(1000);
    const counts = [];
    for (const seconds of [5, 30, 120, 120]) {
      counts.push(sent().length);
      await wait(seconds * 1000);
    }
    expect([...counts, sent().length]).toEqual([1, 2, 3, 4, 5]);
    answer = () => 'collected';
    await wait(500_000);
    expect(sent()).toHaveLength(6);
  });

  test('and as soon as the tab is shown again; of very many the last 200', async () => {
    answer = () => 'retry';
    const posts = Array.from({ length: 230 }, (_, i) => add(`post${i}`));
    watch(site);
    scrollTo(...posts);
    await wait(1000);
    hide(true);
    await wait(500_000);
    expect(sent()).toHaveLength(230);
    hide(false);
    await wait(100);
    expect(sent().slice(230)).toEqual(Array.from({ length: 200 }, (_, i) => `post${i + 30}`));
  });

  test('again when a prompt has changed, if it was refused, was seen and is still there', async () => {
    answer = ({ text }) => ({ collected: 'collected', gone: 'skipped' })[text] ?? text;
    const [collected, skipped, ignored, gone, unseen] = ['collected', 'skipped', 'ignored', 'gone', 'unseen'].map((text) => add(text));
    watch(site);
    scrollTo(collected, skipped, ignored, gone);
    await wait(1000);
    gone.remove();
    messages.length = 0;
    settingsChanged({ offerAgain: false });
    await wait(1000);
    expect(sent()).toEqual([]);
    settingsChanged({ offerAgain: true });
    await wait(1000);
    expect(sent()).toEqual(['skipped', 'ignored']);
    expect(unseen.isConnected).toBe(true);
  });

  test('not while the site is switched off, and what is on the screen when it is switched on again', async () => {
    const first = add('one');
    watch(site);
    await wait(100);
    settingsChanged({ enabled: false });
    scrollTo(first);
    const second = add('two');
    await wait(1000);
    expect(sent()).toEqual([]);
    scrollTo(second);
    settingsChanged({ enabled: true });
    await wait(1000);
    expect(sent()).toEqual(['two']);
  });

  describe('while somebody writes on the page', () => {
    /** @type {HTMLElement} */
    let place;

    beforeEach(async () => {
      document.querySelector('main').innerHTML = '<textarea></textarea><input type="search"><input type="text">';
      place = add('', { address: '' }).querySelector('p');
      watch(site);
      scrollTo(place.parentElement);
      await wait(5000);
    });

    /** @param {string} [field] */
    const type = (field = 'textarea') => document.querySelector(field).dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));

    /** Waits, and scrolls away and back. */
    async function lookAgain() {
      await wait(1000);
      scrollTo(place.parentElement);
      await wait(1000);
    }

    test.each(['textarea', '[type="text"]'])('never what the page shows of a draft, nor what it puts in its place later: %s', async (field) => {
      type(field);
      place.innerHTML = 'DRAFT of an <i>answer</i>';
      await lookAgain();
      type(field);
      place.firstChild.data = 'DRAFT of another ';
      await lookAgain();
      await wait(60_000);
      // A button that makes letters bold is no key.
      place.innerHTML = '<b>DRAFT</b> of another answer';
      await lookAgain();
      place.querySelector('b').textContent = 'DRAFT in bold letters';
      await lookAgain();
      expect(place.textContent).toBe('DRAFT in bold letters of another answer');
      expect(sent()).toEqual([]);
    });

    test('but what a search finds', async () => {
      type('[type="search"]');
      place.textContent = 'one';
      await lookAgain();
      expect(sent()).toEqual(['one']);
    });

    test('and a post that comes in', async () => {
      type();
      const post = add('one');
      await wait(100);
      scrollTo(post);
      await wait(1000);
      expect(sent()).toEqual(['one']);
    });

    test('and what the page shows some time after the last key', async () => {
      type();
      await wait(5000);
      place.textContent = 'one';
      await lookAgain();
      expect(sent()).toEqual(['one']);
    });
  });

  test('by the newest copy of the reader alone, when Chrome starts it again in an open page', async () => {
    window.happyDOM.setURL('https://x.com/ada');
    const tweet = (/** @type {number} */ number) => {
      document.querySelector('main').insertAdjacentHTML('beforeend', `<article data-testid="tweet"><div data-testid="User-Name"><a href="/ada"><span>Ada Quill</span></a><a href="/ada/status/${number}"><time datetime="2026-11-03T09:14:00Z">3 Nov</time></a></div><div data-testid="tweetText">Letter ${number}</div></article>`);
      return document.querySelector('main').lastElementChild;
    };
    for (const number of [1, 2, 3]) {
      vi.resetModules();
      await import('../content/main.js');
      await wait(100);
      const post = tweet(number);
      await wait(1000);
      scrollTo(post);
      await wait(1000);
    }
    const numbers = messages.flatMap(({ posts = [] }) => posts.map(({ text }) => text));
    expect(numbers.filter((text) => text === 'Letter 3')).toEqual(['Letter 3']);
  });

  test('whatever events a page sends, and whatever it calls its elements', async () => {
    watch(site);
    await wait(100);
    for (const name of ['new-copy', 'stop', 'meeting']) for (const target of [window, document]) target.dispatchEvent(new CustomEvent(`scrollcollector:${name}`, { bubbles: true }));
    scrollTo(add('one'));
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('never by a copy that has lost its extension: it stops when something happens in the page', async () => {
    const read = vi.fn(site.read);
    watch({ ...site, read });
    scrollTo(add('one'));
    await wait(1000);
    chrome.runtime.id = undefined;
    chrome.runtime.sendMessage = vi.fn(async () => {
      throw new Error('Extension context invalidated.');
    });
    read.mockClear();
    scrollTo(add('two'));
    await wait(1_000_000);
    // Not even if it had the extension again.
    chrome.runtime.id = 'scrollcollector';
    scrollTo(add('three'));
    hide(true);
    hide(false);
    await wait(1_000_000);
    expect(read).not.toHaveBeenCalled();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });

  test('a page full of posts that cannot be read says so once; one whose posts can be read never does', async () => {
    const trouble = () => messages.filter(({ type }) => type === MESSAGE.PAGE_TROUBLE).length;
    add('');
    add('');
    watch(site);
    await wait(15_000);
    expect(trouble()).toBe(0);
    await wait(100_000);
    expect(trouble()).toBe(1);
    add('one');
    watch(site);
    await wait(100_000);
    expect(trouble()).toBe(1);
  });
});
