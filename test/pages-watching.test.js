// @vitest-environment happy-dom
/**
 * When a post counts as seen, how long reading may take, and what is sent from pages that change while somebody looks at
 * them: content/watcher.js with sender.js, sightings.js and pace.js. browser/pages-watching.spec.js shows such pages to Chrome.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { textOf } from '../content/text.js';
import { watch as watchPage } from '../content/watcher.js';
import { MESSAGE } from '../lib/messages.js';
import { openWindow } from './helpers/screen.js';

/** What ends the readers of a test. @type {(() => void)[]} */
const ends = [];
/** @param {import('../content/site.js').PageSite} site */
const watch = (site) => ends.push(watchPage(site));
/** Ends every reader that runs. */
const stopReaders = () => ends.splice(0).forEach((end) => end());

/** @type {{ type: string, posts?: import('../lib/messages.js').PagePost[] }[]} */
let messages;
/** What the worker says to a post. @type {(post: import('../lib/messages.js').PagePost) => string} */
let answer;
/** What the worker says when a page asks how things stand. */
let isWanted = true;
/** @type {((message: object) => void)[]} */
let listeners;
/** @type {ReturnType<typeof openWindow>} */
let screen;

/** A site with one kind of post. @type {import('../content/site.js').PageSite} */
const site = {
  hosts: ['feed.example'],
  posts: '.post',
  read(post) {
    const text = textOf(post.querySelector('p'));
    const address = post.querySelector('a')?.getAttribute('href') ?? '';
    return text ? { key: address ? `u:${address}` : `t:${text}`, url: address, author: textOf(post.querySelector('b')), authorUrl: '', text, ad: false, image: '' } : null;
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  messages = [];
  answer = () => 'collected';
  isWanted = true;
  listeners = [];
  screen = openWindow();
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'scrollcollector',
      onMessage: { addListener: (/** @type {any} */ listener) => listeners.push(listener) },
      async sendMessage(/** @type {any} */ message) {
        messages.push(structuredClone(message));
        return { ok: true, enabled: isWanted, results: message.posts?.map(answer) };
      }
    }
  });
  window.happyDOM.setURL('https://feed.example/');
  document.documentElement.innerHTML = '<head></head><body><main></main></body>';
});

afterEach(() => {
  hide(false);
  chrome.runtime.id = undefined;
  stopReaders();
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
const sentPosts = () => messages.flatMap(({ posts = [] }) => posts);
const sent = () => sentPosts().map(({ text }) => text);

/**
 * Adds a post to the page, on the screen if nothing else is said.
 * @param {string} text
 * @param {{ author?: string, address?: string, box?: object }} [parts]
 */
function add(text, { author = 'Ada', address = `https://feed.example/${text.split(' ')[0]}`, box = {} } = {}) {
  document.querySelector('main')?.insertAdjacentHTML('beforeend', `<div class="post"><b>${author}</b> ${address && `<a href="${address}">3 h</a>`}<p>${text}</p></div>`);
  const post = /** @type {HTMLElement} */ (document.querySelector('main')?.lastElementChild);
  screen.place(post, box);
  return post;
}

/** Scrolls as a wheel does, in small steps. @param {number} from @param {number} to */
async function scroll(from, to) {
  for (let top = from; top <= to; top += 20) {
    screen.scrollTo(top);
    await wait(1);
  }
  await wait(1000);
}

/** What was sent: the address, and the words under it. */
const sentTo = () => sentPosts().map(({ url, text }) => `${url.split('/').at(-1)}: ${text}`);

/** The article of a page, under the address of the page. @type {import('../content/site.js').PageSite} */
const news = {
  hosts: ['news.example'],
  posts: 'article',
  read(post, { href }) {
    return { key: `u:${href}`, url: href, author: '', authorUrl: '', text: textOf(post), ad: false, image: '' };
  }
};
const letter = '<h1>The letter from the harbour</h1><p>The keeper of the lighthouse wrote about the winter and the storms.</p>';
const bread = '<h1>How to bake bread at home</h1><p>Flour and water, some salt, and a lot of patience.</p>';
const [letterText, breadText] = [letter, bread].map((html) => html.replace('</h1><p>', '\n\n').replace(/<[^>]+>/g, ''));

/** @param {string} name */
const goToNews = (name) => window.happyDOM.setURL(`https://news.example/${name}`);

/** @param {string} html */
function showNews(html) {
  document.body.innerHTML = `<article>${html}</article>`;
  const article = /** @type {HTMLElement} */ (document.querySelector('article'));
  screen.place(article, {});
  return article;
}

describe('a post counts as seen', () => {
  test('when half of it is in the window, and not before', async () => {
    add('one', { box: { top: 1000, height: 400 } });
    watch(site);
    await scroll(0, 380);
    expect(sent()).toEqual([]);
    await scroll(380, 420);
    expect(sent()).toEqual(['one']);
  });

  test.each([5000, 120_000])('when it fills half of the window, however long it is: %i pixels', async (height) => {
    add('one', { box: { top: 1000, height } });
    watch(site);
    await scroll(0, 580);
    expect(sent()).toEqual([]);
    await scroll(580, 900);
    expect(sent()).toEqual(['one']);
  });

  test('when half of what fits into a narrow or enlarged window is there', async () => {
    screen = openWindow({ width: 600, height: 700 });
    add('one', { box: { width: 1300, height: 160 } });
    add('two', { box: { top: 200, width: 1300, height: 3000 } });
    watch(site);
    await wait(1000);
    expect(sent()).toEqual(['one', 'two']);
  });

  test('not when only its edge looks into the window, however high it is', async () => {
    add('one', { box: { left: 940, width: 600, height: 700 } });
    watch(site);
    await wait(1000);
    expect(sent()).toEqual([]);
    screen.scrollTo(0, 300);
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('by the first of its parts that has a place, when it has none itself', async () => {
    const post = add('one');
    post.style.display = 'contents';
    post.insertAdjacentHTML('afterbegin', '<style>b { color: red }</style><i style="display: contents"><span style="display: none"></span><u></u></i>');
    screen.place(post, { width: 0, height: 0, top: -1e6 });
    screen.place(/** @type {Element} */ (post.querySelector('u')), { top: 1000 });
    watch(site);
    await wait(1000);
    expect(sent()).toEqual([]);
    screen.scrollTo(600);
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('also when the page has put another part in that place since', async () => {
    const post = add('one');
    post.style.display = 'contents';
    screen.place(post, { width: 0, height: 0, top: -1e6 });
    watch(site);
    await wait(1000);
    post.querySelector('b')?.replaceWith(Object.assign(document.createElement('b'), { textContent: 'Ada' }));
    await wait(1000);
    screen.place(/** @type {Element} */ (post.querySelector('b')), {});
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });
});

describe('what a page holds does not stop the reader', () => {
  test('a post that cannot be read', async () => {
    for (const text of ['one', 'broken', 'two']) add(text);
    watch({
      ...site,
      read(post, page) {
        if (post.textContent?.includes('broken')) throw new TypeError('Invalid URL');
        return site.read(post, page);
      }
    });
    await wait(1000);
    expect(sent()).toEqual(['one', 'two']);
  });

  test('a part in which posts cannot be looked for', async () => {
    document.querySelector('main')?.insertAdjacentHTML('beforeend', '<section></section><section><a href="http://[">broken</a></section>');
    document.querySelector('section')?.append(add('one'));
    watch({
      ...site,
      find(part) {
        const inside = [part, ...part.querySelectorAll('*')];
        for (const link of inside.filter((one) => one.matches('a'))) new URL(String(link.getAttribute('href')));
        return inside.filter((one) => one.matches('.post'));
      }
    });
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test('a page in which they can be looked for nowhere: trying takes a thirtieth of the time', async () => {
    let [looks, spent] = [0, 0];
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    for (let i = 0; i < 1000; i++) add(`post${i}`);
    watch({
      ...site,
      find() {
        looks++;
        spent += 5;
        throw new TypeError('Cannot read properties of null');
      }
    });
    await wait(60_000);
    expect(looks).toBeGreaterThan(20);
    expect((looks * 5) / 60_000).toBeLessThan(0.04);
  });
});

describe('a post is sent', () => {
  test('again when the page says only later where it stands', async () => {
    const post = add('one', { address: '' });
    watch(site);
    await wait(1000);
    post.querySelector('b')?.insertAdjacentHTML('afterend', '<a href="https://feed.example/one">3 h</a>');
    await wait(1000);
    expect(sentPosts()).toMatchObject([{ key: 't:one', url: '' }, { key: 'u:https://feed.example/one', url: 'https://feed.example/one' }]);
  });

  test('again with its address, when the page names it by a number and says only later where it stands', async () => {
    const post = add('one', { address: '' });
    watch({
      ...site,
      read(element, page) {
        const parts = site.read(element, page);
        return parts && { ...parts, key: 'x:7' };
      }
    });
    await wait(1000);
    post.querySelector('b')?.insertAdjacentHTML('afterend', '<a href="https://feed.example/one">3 h</a>');
    await wait(1000);
    expect(sentPosts()).toMatchObject([{ key: 'x:7', url: '' }, { key: 'x:7', url: 'https://feed.example/one' }]);
  });

  test('from a hidden tab only when the person is there again', async () => {
    const post = add('one');
    watch(site);
    await wait(1000);
    hide(true);
    /** @type {Element} */ (post.querySelector('p')).append(', and all the rest of the letter');
    await wait(10_000);
    expect(sent()).toEqual(['one']);
    hide(false);
    await wait(1000);
    expect(sent()).toEqual(['one', 'one, and all the rest of the letter']);
  });

  test('not when it has come and gone in a hidden tab', async () => {
    watch(site);
    await wait(1000);
    hide(true);
    add('one');
    await wait(1000);
    screen.scrollTo(5000);
    await wait(1000);
    hide(false);
    await wait(1000);
    expect(sent()).toEqual([]);
  });

  test('at once when the person leaves the tab, also what was only just on the screen', async () => {
    let spent = 0;
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    for (const text of ['one', 'two', 'three']) add(text, { box: { top: 1000 } });
    watch({
      ...site,
      read(post, page) {
        spent += 10;
        return site.read(post, page);
      }
    });
    await wait(1000);
    screen.scrollTo(900);
    expect(sent()).toEqual([]);
    hide(true);
    expect(sent()).toEqual(['one', 'two', 'three']);
  });

  test('after the page had its turn between two pieces of work', async () => {
    let spent = 0;
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    /** @type {string[]} */
    const turns = [];
    for (const text of ['one', 'two', 'three']) add(text);
    watch({
      ...site,
      read(post, page) {
        spent += 10;
        turns.push('reader');
        setTimeout(() => turns.push('page'));
        return site.read(post, page);
      }
    });
    await wait(100);
    expect(turns.slice(0, 6)).toEqual(['reader', 'page', 'reader', 'page', 'reader', 'page']);
  });

  test('later, however many wait for another try', async () => {
    answer = () => 'retry';
    const texts = Array.from({ length: 450 }, (_, i) => `post${i}`);
    for (const text of texts) add(text);
    watch(site);
    await wait(1000);
    expect(sent()).toHaveLength(450);
    messages.length = 0;
    answer = () => 'collected';
    await wait(6000);
    expect(sent()).toHaveLength(200);
    await wait(60_000);
    expect(sent().sort()).toEqual(texts.sort());
  });
});

describe('a page that changes while somebody looks at it', () => {
  test('a card that is used again: the new words have the old link for a moment', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(1000);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'two about bread, and how to bake it at home with patience';
    await wait(200);
    card.querySelector('a')?.setAttribute('href', 'https://feed.example/two');
    await wait(1000);
    expect(sentTo()).toEqual(['one: one about the lighthouse and the winter', 'two: two about bread, and how to bake it at home with patience']);
  });

  test('a card that is used again: the old words have the new link for a moment', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(1000);
    card.querySelector('a')?.setAttribute('href', 'https://feed.example/two');
    await wait(200);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'two about bread';
    await wait(1000);
    expect(sentTo()).toEqual(['one: one about the lighthouse and the winter', 'two: two about bread']);
  });

  test('the next article: its title comes before its text', async () => {
    goToNews('letter');
    const article = showNews(letter);
    watch(news);
    await wait(1000);
    goToNews('bread');
    article.querySelector('h1')?.replaceWith(Object.assign(document.createElement('h1'), { textContent: 'How to bake bread at home' }));
    await wait(150);
    article.innerHTML = bread;
    await wait(1000);
    expect(sentTo()).toEqual([`letter: ${letterText}`, `bread: ${breadText}`]);
  });

  test.each([['after it was sent', 1000], ['before it could be sent', 200]])('the next article: its address comes before its words, %s', async (_, milliseconds) => {
    goToNews('letter');
    const article = showNews(letter);
    watch(news);
    await wait(milliseconds);
    goToNews('bread');
    article.append(document.createElement('footer'));
    await wait(300);
    article.innerHTML = bread;
    await wait(2000);
    expect(sentTo()).toEqual([`letter: ${letterText}`, `bread: ${breadText}`]);
  });

  test('the next article: it is there before its address, in a place of its own', async () => {
    goToNews('letter');
    showNews(letter);
    watch(news);
    await wait(1000);
    showNews(bread);
    await wait(500);
    goToNews('bread');
    await wait(2000);
    expect(sentTo()).toEqual([`letter: ${letterText}`, `bread: ${breadText}`]);
  });

  test('other words that stay under an address are what stands there now, although they are fewer', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(1000);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'an answer to it';
    await wait(900);
    expect(sentTo()).toHaveLength(1);
    await wait(1000);
    expect(sentTo()).toEqual(['one: one about the lighthouse and the winter', 'one: an answer to it']);
  });

  test('but not when they change again and again', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(1000);
    for (const word of ['bread', 'storms', 'ships', 'salt', 'letters', 'harbours', 'lamps']) {
      /** @type {Element} */ (card.querySelector('p')).textContent = `${word}, ${word}, ${word}, ${word}`;
      await wait(5000);
    }
    expect(sentTo()).toHaveLength(4);
  });

  test('what is seen only as long as it is unclear is not lost', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(1000);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'two about bread, and how to bake it at home with patience';
    await wait(300);
    card.querySelector('a')?.setAttribute('href', 'https://feed.example/two');
    screen.scrollTo(5000);
    await wait(1000);
    expect(sentTo().at(-1)).toBe('two: two about bread, and how to bake it at home with patience');
  });

  test('what was seen before that is sent when the person leaves meanwhile', async () => {
    const card = add('one about the lighthouse and the winter');
    watch(site);
    await wait(50);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'two about bread, and how to bake it at home with patience';
    await wait(200);
    expect(sentTo()).toEqual([]);
    hide(true);
    expect(sentTo()).toEqual(['one: one about the lighthouse and the winter']);
  });

  test('a post that waits to be sent is what the page shows now', async () => {
    const card = add('one about the lighthouse and the winter, read by 14 people');
    watch(site);
    await wait(50);
    /** @type {Element} */ (card.querySelector('p')).textContent = 'one about the lighthouse and the winter, read by 7';
    await wait(1000);
    expect(sentTo()).toEqual(['one: one about the lighthouse and the winter, read by 7']);
  });

  test('a post in which a number never stands still is sent, and only once', async () => {
    const card = add('one about the lighthouse and the winter, 0 seconds ago, by Ada');
    watch(site);
    for (let second = 1; second < 100; second++) {
      await wait(100);
      /** @type {Element} */ (card.querySelector('p')).textContent = `one about the lighthouse and the winter, ${second} seconds ago, by Ada`;
    }
    await wait(2000);
    expect(sentTo()).toHaveLength(1);
  });
});

describe('a page to which nobody could say anything', () => {
  /** @param {boolean} enabled */
  const say = (enabled) => listeners.forEach((listener) => listener({ type: MESSAGE.PAGE_STATE, enabled, offerAgain: false }));
  /** The person comes back to it with the Back button. */
  const comeBack = () => dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

  test('asks again how things stand when it comes back', async () => {
    isWanted = false;
    add('one');
    watch(site);
    await wait(1000);
    expect(sent()).toEqual([]);
    isWanted = true;
    comeBack();
    await wait(1000);
    expect(sent()).toEqual(['one']);
    isWanted = false;
    comeBack();
    await wait(1000);
    add('two');
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });

  test.each([
    ['when it comes back', () => comeBack()],
    ['when reading was off for a while', () => [false, true].forEach(say)]
  ])('offers again what was refused, %s', async (_, happen) => {
    answer = ({ text }) => (/two|gone/.test(text) ? 'skipped' : 'collected');
    const posts = ['one', 'two', 'gone'].map((text) => add(text));
    watch(site);
    await wait(1000);
    posts[2].remove();
    await wait(1000);
    messages.length = 0;
    happen();
    await wait(1000);
    expect(sent()).toEqual(['two']);
    // It comes in again further down.
    add('gone');
    await wait(1000);
    expect(sent()).toEqual(['two', 'gone']);
  });

  test('sends what had to wait as soon as reading goes on', async () => {
    answer = () => 'retry';
    add('one');
    watch(site);
    await wait(1000);
    say(false);
    await wait(60_000);
    messages.length = 0;
    answer = () => 'collected';
    say(true);
    await wait(100);
    expect(sent()).toEqual(['one']);
  });

  test('reads what it did not get to before reading was switched off', async () => {
    const post = add('one');
    watch(site);
    await wait(0);
    say(false);
    await wait(1000);
    expect(sent()).toEqual([]);
    screen.scrollTo(5000);
    say(true);
    await wait(1000);
    expect(sent()).toEqual([]);
    screen.place(post, { top: 5000 });
    await wait(1000);
    expect(sent()).toEqual(['one']);
  });
});

describe('the pages of a site that nobody has described', () => {
  const LETTER = 'The keeper of the lighthouse wrote a long letter about the winter, the storms and the ships that did not come home.';
  const BREAD = 'Flour and water, some salt, and a lot of patience: this is how the bread of the keeper is made, step by step.';

  /** The reader for all other sites. Every page has its own copy of it. @type {import('../content/site.js').PageSite} */
  let everywhere;
  beforeEach(async () => {
    vi.resetModules();
    ({ everywhere } = await import('../content/sites/everywhere.js'));
    goTo('/letter');
    document.documentElement.innerHTML = '<head><title>A letter - News</title><link rel="canonical" href="https://news.example/letter"><meta property="og:type" content="article"><meta property="og:image" content="https://news.example/letter.jpg"><meta property="og:title" content="A letter from the lighthouse"></head><body><main></main></body>';
  });

  /** @param {string} path */
  const goTo = (path) => window.happyDOM.setURL(`https://news.example${path}`);

  /** Puts an article on the page, below the others. @param {{ title: string, author?: string, words: string, top?: number }} parts */
  function publish({ title, author, words, top = 0 }) {
    const byline = author ? `<p class="byline">By <a rel="author" href="/people/${author}">${author}</a></p>` : '';
    document.querySelector('main')?.insertAdjacentHTML('beforeend', `<article><h1>${title}</h1>${byline}<div><p>${words}</p><p>${words}</p></div></article>`);
    const article = /** @type {Element} */ (document.querySelector('main')?.lastElementChild);
    screen.place(article, { top, height: 700 });
    return article;
  }

  test('an article is read, although reading was switched off when it had just been found', async () => {
    let spent = 0;
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    publish({ title: 'A letter from the lighthouse', author: 'Ada', words: LETTER });
    const say = (/** @type {boolean} */ enabled) => listeners.forEach((listener) => listener({ type: MESSAGE.PAGE_STATE, enabled }));
    let hasFound = false;
    watch({
      ...everywhere,
      find(part) {
        spent += 10;
        // The page has its turn before the article is read.
        if (!hasFound) setTimeout(() => say(false));
        hasFound = true;
        return /** @type {any} */ (everywhere).find(part);
      }
    });
    await wait(1000);
    expect(sent()).toEqual([]);
    say(true);
    await wait(1000);
    expect(sentPosts()).toMatchObject([{ url: 'https://news.example/letter', author: 'Ada' }]);
  });

  test.each([['with a name below its title', 'Ben'], ['without one', undefined]])('the next article, which comes below the first one while a person scrolls, %s', async (_, author) => {
    document.head.insertAdjacentHTML('beforeend', '<script type="application/ld+json">{ "@type": "NewsArticle", "author": { "@type": "Person", "name": "Ada" } }</script>');
    publish({ title: 'A letter from the lighthouse', author: 'Ada', words: LETTER });
    watch(everywhere);
    await wait(1000);
    publish({ title: 'How to bake bread', author, words: BREAD, top: 1000 });
    await wait(500);
    screen.scrollTo(900);
    goTo('/bread');
    document.title = 'How to bake bread - News';
    await wait(2000);
    expect(sentPosts()).toMatchObject([
      { url: 'https://news.example/letter', author: 'Ada', image: 'https://news.example/letter.jpg', text: `A letter from the lighthouse\n\n${LETTER}\n\n${LETTER}` },
      { url: 'https://news.example/bread', author: author ?? '', image: '', text: `How to bake bread\n\n${BREAD}\n\n${BREAD}` }
    ]);
    // Back at the first one, there is nothing new.
    screen.scrollTo(0);
    goTo('/letter');
    document.title = 'A letter - News';
    await wait(5000);
    expect(sentPosts()).toHaveLength(2);
  });

  test('a page that changes its address all the time is not looked at each time', async () => {
    let looks = 0;
    let spent = 0;
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    publish({ title: 'A letter from the lighthouse', author: 'Ada', words: LETTER });
    watch({
      ...everywhere,
      find(part) {
        if (part === document.documentElement) {
          looks++;
          spent += 50;
        }
        return /** @type {any} */ (everywhere).find(part);
      }
    });
    await wait(1000);
    for (let answer = 0; answer < 300; answer++) {
      goTo(`/letter/${answer}`);
      document.querySelector('main')?.setAttribute('contenteditable', 'false');
      await wait(100);
    }
    expect(looks).toBeGreaterThan(5);
    expect((looks * 50) / 31_000).toBeLessThan(0.04);
  });
});

describe('the time of a page is its own', () => {
  /** Reading takes no time in a test, so it is told how much it did. */
  let spent = 0;
  let readings = 0;
  /** Milliseconds that reading a post takes. */
  let cost = 0;

  /** @type {import('../content/site.js').PageSite} */
  const slow = {
    ...site,
    read(post, page) {
      if (post.textContent?.includes('long')) {
        readings++;
        spent += cost;
      }
      return site.read(post, page);
    }
  };

  /** @param {string} text */
  function addLong(text) {
    const post = add(text);
    post.insertAdjacentHTML('beforeend', '<i></i>'.repeat(500));
    return post;
  }
  /** @param {HTMLElement} post @param {string} text */
  const write = (post, text) => /** @type {Element} */ (post.querySelector('p')).append(text);

  beforeEach(() => {
    [spent, readings, cost] = [0, 0, 200];
    vi.stubGlobal('performance', { now: () => Date.now() + spent });
    post = addLong('one long story');
    watch(slow);
  });
  /** @type {HTMLElement} */
  let post;

  test('however often something in a long post changes, reading it again takes a thirtieth of the time', async () => {
    await wait(1000);
    const start = readings;
    for (let turn = 0; turn < 600; turn++) {
      write(post, ` ${turn}`);
      await wait(100);
    }
    expect(readings - start).toBeGreaterThan(5);
    expect(((readings - start) * cost) / 60_000).toBeLessThan(0.034);
  });

  test('what has changed meanwhile is read once, and all of it', async () => {
    await wait(1000);
    const start = readings;
    for (const word of [' and', ' then', ' the end of it all']) {
      write(post, word);
      await wait(100);
    }
    expect(readings).toBe(start);
    await wait(10_000);
    expect(readings).toBe(start + 1);
    expect(sent()).toEqual(['one long story', 'one long story and then the end of it all']);
  });

  test('at once when the person leaves', async () => {
    await wait(1000);
    write(post, ' and then the end of it all');
    await wait(100);
    hide(true);
    expect(sent()).toEqual(['one long story', 'one long story and then the end of it all']);
  });

  describe('an article that is a whole page', () => {
    /** @type {HTMLElement} */
    let article;
    beforeEach(async () => {
      stopReaders();
      messages.length = 0;
      goToNews('letter');
      article = showNews(letter + '<i></i>'.repeat(500));
      watch({
        ...news,
        read(element, page) {
          readings++;
          spent += cost;
          return news.read(element, page);
        }
      });
      await wait(1000);
      article.append(' And that was all.');
      await wait(200);
      readings = 0;
    });

    test('the next one does not wait for its rest, although its title comes first', async () => {
      goToNews('bread');
      article.querySelector('h1')?.replaceWith(Object.assign(document.createElement('h1'), { textContent: 'How to bake bread at home' }));
      await wait(150);
      article.innerHTML = bread + '<i></i>'.repeat(500);
      await wait(1500);
      expect(sentTo().at(-1)).toBe(`bread: ${breadText}`);
      expect(sentTo().filter((post) => post.startsWith('bread'))).toHaveLength(1);
    });

    test('however often the page has a new address, reading it again takes at most twice that share', async () => {
      for (let turn = 0; turn < 600; turn++) {
        goToNews(`letter?place=${turn}`);
        article.append(` ${turn}`);
        await wait(100);
      }
      expect(readings).toBeGreaterThan(5);
      expect((readings * cost) / (60_000 + readings * cost)).toBeLessThan(2 / 30);
    });

    test('while it is unclear which one it is, the second look is enough', async () => {
      goToNews('bread');
      article.querySelector('h1')?.replaceWith(Object.assign(document.createElement('h1'), { textContent: 'How to bake bread at home' }));
      for (let turn = 0; turn < 9; turn++) {
        await wait(100);
        article.append(` ${turn}`);
      }
      expect(readings).toBe(1);
      await wait(1000);
      expect(readings).toBe(2);
    });
  });

  test('other posts do not wait for a long one', async () => {
    await wait(1000);
    add('two');
    await wait(500);
    expect(sent()).toEqual(['one long story', 'two']);
  });

  test('what a click uncovers is read, soon after it and once more a moment later', async () => {
    cost = 10;
    const [more, rest] = ['<span style="display: none"> and more</span>', '<span style="display: none"> and all the rest of it</span>'].map((html) => {
      post.querySelector('p')?.insertAdjacentHTML('beforeend', html);
      return /** @type {HTMLElement} */ (post.querySelector('p')?.lastElementChild);
    });
    await wait(5000);
    messages.length = 0;
    // The first style changes with the click, the second one at the end of an animation.
    more.style.display = 'inline';
    post.dispatchEvent(new Event('click', { bubbles: true }));
    await wait(100);
    const start = readings;
    rest.style.display = 'inline';
    await wait(1500);
    expect(readings).toBe(start + 1);
    expect(sent()).toEqual(['one long story and more and all the rest of it']);
  });

  test.each([
    // Whoever is the first to ask for the place of something waits for that.
    ['the page has to lay itself out', addLong, (/** @type {HTMLElement} */ card) => {
      card.getBoundingClientRect = () => {
        [spent, cost] = [spent + cost, 0];
        return new DOMRect(0, 0, 600, 100);
      };
    }],
    ['the computer is busy', add, () => {}]
  ])('a post does not count as long because %s', async (_, addCard, prepare) => {
    await wait(20_000);
    const card = addCard('two long stories<span style="display: none"> and all the rest of them</span>');
    prepare(card);
    await wait(5000);
    card.dispatchEvent(new Event('click', { bubbles: true }));
    /** @type {HTMLElement} */ (card.querySelector('span')).style.display = 'inline';
    await wait(5000);
    expect(sent()).toEqual(['one long story', 'two long stories', 'two long stories and all the rest of them']);
  });

  test('a click on a long post costs nothing when nothing was uncovered', async () => {
    const rest = document.createElement('span');
    rest.style.display = 'none';
    rest.textContent = ' and all the rest of it';
    post.querySelector('p')?.append(rest);
    await wait(20_000);
    const start = readings;
    post.dispatchEvent(new Event('click', { bubbles: true }));
    await wait(5000);
    expect(readings).toBe(start);
    post.dispatchEvent(new Event('click', { bubbles: true }));
    rest.style.display = 'inline';
    post.getBoundingClientRect = () => new DOMRect(0, 0, 600, 200);
    await wait(5000);
    expect(readings).toBe(start + 1);
    expect(sent().at(-1)).toBe('one long story and all the rest of it');
  });
});

describe('words that nobody sees or wrote', () => {
  test.each([
    ['words far outside of the page', '<span style="position: absolute; left: -9999px">hashtag soup</span>'],
    ['above it', '<span style="position: absolute; top: -10000px">hashtag soup</span>'],
    ['and on the other side, where a language runs from right to left', '<span style="position: absolute; right: -9999px">hashtag soup</span>'],
    ['characters of a font that draws icons', '\uE001 \u{F0001}'],
    ['the readings above Japanese words', '<ruby><rp>(</rp><rt>soup</rt><rp>)</rp></ruby>']
  ])('%s are not read', (_, html) => {
    document.body.innerHTML = `<div id="post">Soup ${html}</div>`;
    expect(textOf(document.querySelector('#post'))).toBe('Soup');
  });
});
