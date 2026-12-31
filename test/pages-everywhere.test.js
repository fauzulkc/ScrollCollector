// @vitest-environment happy-dom
/**
 * What the page reader takes from sites nobody has described: content/sites/everywhere.js. The pages, and the posts a
 * person finds on them, are in fixtures/pages.
 */
import fs from 'node:fs';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { abridged, EVERYWHERE, FLARUM } from './fixtures/pages/expected.js';

/** Fields as sites and their editors build them. */
const FIELDS = [
  '<div contenteditable="true" role="textbox"><p dir="auto"><span>DRAFT of a comment that is much longer than the post above it, and that nobody else should ever see.</span></p></div>',
  '<div contenteditable=""><p>DRAFT of a comment that is much longer than the post above it, and that nobody else should ever see.</p></div>',
  '<form><h3>Leave a reply</h3><textarea>DRAFT of a comment that is much longer than the post above it</textarea></form>',
  '<div role="textbox" dir="auto" lang="en"><span>DRAFT of a comment that is much longer than the post above it, and that nobody else should ever see.</span></div>'
];

/** @type {import('../content/site.js').PageSite} */
let everywhere;

/** Every page has its own copy of the reader. */
async function startReader() {
  vi.resetModules();
  ({ everywhere } = await import('../content/sites/everywhere.js'));
}
beforeEach(startReader);

/** @param {string} address @param {string} html */
function open(address, html) {
  window.happyDOM.setURL(address);
  document.documentElement.innerHTML = html;
}

/**
 * @param {string} name
 * @param {(html: string) => string} [change]
 * @param {string} [address]
 * @returns the posts a person finds on the page if nothing is changed
 */
function openFixture(name, change = (html) => html, address) {
  const page = [...EVERYWHERE, FLARUM].find(({ file }) => file === `${name}.html`);
  open(address ?? page.address, change(fs.readFileSync(`${import.meta.dirname}/fixtures/pages/${page.file}`, 'utf8')));
  return page.posts;
}

/** @param {Iterable<Element>} elements @returns {Element[]} from top to bottom */
const inOrder = (elements) => Array.from(new Set(elements)).sort((one, other) => (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1));

/** @param {Iterable<Element>} found */
const readAll = (found) => inOrder(found).map((post) => everywhere.read(post, location)).filter((post) => post !== null);

/** Reads the posts that a new part of the page brings. @param {Element} [part] */
const postsIn = (part = document.documentElement) => readAll(everywhere.find(part));

/** @param {import('../content/site.js').PostParts[]} posts */
const shown = (posts) => posts.map(({ url, author, authorUrl, text }) => ({ url, author, authorUrl, text: abridged(text) }));

describe('the posts of a page, each with its own address and author, and nothing else', () => {
  test.each(EVERYWHERE.map(({ file }) => file.replace('.html', '')))('%s', (name) => {
    const posts = openFixture(name);
    const read = postsIn();
    expect(shown(read)).toEqual(posts);
    expect(read.map(({ key, ad }) => ({ key, ad }))).toEqual(posts.map(({ url }) => ({ key: `u:${url}`, ad: false })));
  });

  test.each(EVERYWHERE.map(({ file }) => file.replace('.html', '')))('%s: a half-written comment changes nothing', (name) => {
    const posts = openFixture(name);
    // Where all posts stand in one form, none is read as long as somebody can write in it.
    const isForm = document.querySelector('form h5') !== null;
    document.querySelectorAll('h1, h2, h3, p, li, time').forEach((part, i) => (part.closest('a') ?? part).insertAdjacentHTML('afterend', FIELDS[i % FIELDS.length]));
    expect(shown(postsIn())).toEqual(isForm ? [] : posts);
  });

  test.each(EVERYWHERE.map(({ file }) => file.replace('.html', '')))('%s: they are found while the whole page is still transparent, and read once it can be seen', (name) => {
    const posts = openFixture(name);
    document.body.style.opacity = '0';
    const found = everywhere.find(document.documentElement);
    expect(shown(readAll(found))).toEqual([]);
    document.body.style.opacity = '';
    expect(shown(readAll(found))).toEqual(posts);
  });

  test.each(EVERYWHERE.map(({ file }) => file.replace('.html', '')))('%s: also when they come one after the other', async (name) => {
    const posts = openFixture(name);
    const cards = inOrder(everywhere.find(document.documentElement));
    const places = cards.map((card) => document.createComment(card.className));
    cards.forEach((card, i) => card.replaceWith(places[i]));
    await startReader();
    everywhere.find(document.documentElement);
    const found = cards.flatMap((card, i) => {
      places[i].replaceWith(card);
      return Array.from(everywhere.find(card));
    });
    expect(shown(readAll(found))).toEqual(posts);
  });
});

/** Adds HTML to an element, and reads the posts it brings. @param {string} selector @param {string} html */
function add(selector, html) {
  const box = document.querySelector(selector);
  const before = new Set(box.children);
  box.insertAdjacentHTML('beforeend', html);
  return Array.from(box.children).filter((part) => !before.has(part)).flatMap((part) => postsIn(part));
}

/** @param {{ author: string, text: string, id?: string }} reply */
const replyOf = ({ author, text, id = '' }) => `<div class="reply" id="${id}"><a href="/u/${author}">${author}</a> <time>3 Nov</time><p>${text}</p></div>`;
const PARAGRAPH = 'Nobody had opened the gate for years, so the first visitors were surprised by the garden behind it.';
const TEXT = `<p>${PARAGRAPH}</p><p>${PARAGRAPH}</p>`;
/** How pages say that they are an article. */
const PUBLISHED = '<meta property="og:type" content="article">';

describe('a page that changes', () => {
  test('answers that come later are read, each of them once', () => {
    open('https://board.example/t/7', `<main><h1>Gates</h1><div class="thread">${replyOf({ author: 'ada', text: 'Who has the key?' })}${replyOf({ author: 'ben', text: 'I do.' })}</div></main>`);
    expect(postsIn().map(({ author }) => author)).toEqual(['ada', 'ben']);
    expect(add('.thread', replyOf({ author: 'cleo', text: 'Bring it on Friday.' }))).toMatchObject([{ author: 'cleo', text: 'Bring it on Friday.' }]);
  });

  test.each([
    ['Thanks <a href="/u/ada">@ada</a>!', 'Thanks @ada!'],
    ['Soup with <a href="/bread">rye bread</a>', 'Soup with rye bread'],
    [`Look what I found.<blockquote>${PARAGRAPH} ${PARAGRAPH}</blockquote>What do you say?`, `Look what I found.\n\n${PARAGRAPH} ${PARAGRAPH}\n\nWhat do you say?`],
    [`<span>${PARAGRAPH} ${PARAGRAPH}</span> <a href="/u/ada">@ada</a>`, `${PARAGRAPH} ${PARAGRAPH} @ada`]
  ])('an answer has all of its words, also those of a link or a quotation: %s', (html, text) => {
    open('https://board.example/t/7', `<main><h1>Gates</h1><div>${replyOf({ author: 'ada', text: 'Who has the key?' })}${replyOf({ author: 'ben', text: html })}</div></main>`);
    expect(postsIn()).toMatchObject([{ author: 'ada', text: 'Who has the key?' }, { author: 'ben', text }]);
  });

  test('the first story of a list is a story as soon as the second one is there', () => {
    const story = (/** @type {number} */ number) => `<li><h2><a href="/stories/${number}">The gate opens for the ${number}. time</a></h2></li>`;
    open('https://gates.example/', `<main><ul>${story(1)}</ul></main>`);
    expect(postsIn()).toEqual([]);
    expect(add('ul', story(2)).map(({ url }) => url)).toEqual(['https://gates.example/stories/1', 'https://gates.example/stories/2']);
  });

  test('an article whose text comes piece by piece is one post', () => {
    open('https://gates.example/stories/1', '<main><article><h1>The gate opens again</h1><div class="text"></div></article></main>');
    expect(postsIn()).toEqual([]);
    expect(add('.text', `<p>${PARAGRAPH}</p>`)).toEqual([]);
    expect(add('.text', `<p>${PARAGRAPH}</p>`)).toMatchObject([{ url: 'https://gates.example/stories/1', text: `The gate opens again\n\n${PARAGRAPH}\n\n${PARAGRAPH}` }]);
  });

  test('comments that come later do not change an article', () => {
    open('https://gates.example/stories/1', `<head>${PUBLISHED}</head><main><h1>The gate opens again</h1><div><a rel="author" href="/u/noor">Noor</a> <time>2 Nov</time>${TEXT}</div><div id="below"></div></main>`);
    const found = everywhere.find(document.documentElement);
    const article = readAll(found);
    expect(article).toMatchObject([{ author: 'Noor' }]);
    expect(add('#below', replyOf({ author: 'ada', text: PARAGRAPH }) + replyOf({ author: 'ben', text: PARAGRAPH }))).toEqual([]);
    expect(readAll(found)).toEqual(article);
  });

  test('an article is read again when its page has drawn it anew', () => {
    open('https://gates.example/stories/1', `<main><article><h1>The gate opens again</h1>${TEXT}</article></main>`);
    const article = postsIn();
    expect(article).toHaveLength(1);
    document.querySelector('article').replaceWith(document.querySelector('article').cloneNode(true));
    expect(postsIn(document.querySelector('article'))).toEqual(article);
  });

  test('links that were there before a status are no posts beside it', () => {
    const links = [1, 2].map((number) => `<li><a href="/news/${number}">Everybody talks about the open gate, part ${number}</a></li>`);
    open('https://pond.example/@ada/1001', `<head>${PUBLISHED}</head><ul>${links.join('')}</ul><div id="app"></div>`);
    const early = everywhere.find(document.documentElement);
    document.querySelector('#app').innerHTML = '<div><a href="/@ada"><strong>Ada Quill</strong></a><p>The gate is open again, bring biscuits.</p><a href="/@ada/1001"><time>3 Nov</time></a></div>';
    expect(readAll([...early, ...everywhere.find(document.querySelector('#app'))]).map(({ text }) => text)).toEqual(['The gate is open again, bring biscuits.']);
  });

  test('what stands in for a post that is out of sight is none', () => {
    openFixture('mastodon');
    const [first] = inOrder(everywhere.find(document.documentElement));
    expect(everywhere.read(first, location)).toMatchObject({ author: 'Ada Quill' });
    first.innerHTML = '<div style="opacity: 0"><span>Ada Quill</span><span>&lt;p&gt;The gate is open again, bring biscuits.&lt;/p&gt;</span></div>';
    expect(everywhere.read(first, location)).toBeNull();
  });

  test('a site that shows its stories without loading another page', () => {
    const list = '<main><ul><li><h2><a href="/stories/1">The gate opens again</a></h2></li><li><h2><a href="/stories/2">Who has the key?</a></h2></li></ul></main>';
    const story = `<main><article><h1>The gate opens again</h1><p>${PARAGRAPH}</p><p>${PARAGRAPH}</p></article></main>`;
    const show = (/** @type {string} */ path, /** @type {string} */ html) => {
      window.happyDOM.setURL(`https://gates.example${path}`);
      document.body.innerHTML = html;
      return postsIn(document.querySelector('main')).map(({ url, text }) => `${new URL(url).pathname} ${text.split('\n')[0]}`);
    };
    open('https://gates.example/', '<head><link rel="canonical" href="https://gates.example/"></head>');
    expect(show('/', list)).toEqual(['/stories/1 The gate opens again', '/stories/2 Who has the key?']);
    expect(show('/stories/1', story)).toEqual(['/stories/1 The gate opens again']);
    expect(show('/', list)).toEqual(['/stories/1 The gate opens again', '/stories/2 Who has the key?']);
  });
});

/** The posts of a list of two. @param {(number: number) => string} cardOf */
function listOf(cardOf) {
  open('https://gates.example/', `<main><ul>${cardOf(1)}${cardOf(2)}</ul></main>`);
  return postsIn();
}
const SUMMARY = 'Nobody had believed that it would ever move again.';

describe('the headline and the author of a story', () => {
  test.each([
    ['above its summary', (/** @type {string} */ link) => `<h3>${link}</h3><p>${SUMMARY}</p>`, '\n\n'],
    ['in the line above it', (/** @type {string} */ link) => `${link}<br>${SUMMARY}`, '\n\n'],
    ['in bold, at the beginning of its line', (/** @type {string} */ link) => `<p><b>${link}</b> ${SUMMARY}</p>`, ' ']
  ])('the headline stands %s', (_, cardOf, between) => {
    const posts = listOf((number) => `<li>${cardOf(`<a href="/stories/${number}">The gate opens for the ${number}. time</a>`)}</li>`);
    expect(posts.map(({ text }) => text)).toEqual([1, 2].map((number) => `The gate opens for the ${number}. time${between}${SUMMARY}`));
  });

  test.each([
    ['a link in a heading', (/** @type {number} */ number) => `<h2><a href="/stories/${number}">The gate opens for the ${number}. time</a></h2>`],
    ['a heading in a link', (/** @type {number} */ number) => `<a href="/stories/${number}"><h2>The gate opens for the ${number}. time</h2></a>`]
  ])('without a box around each story its summary ends where something else begins: %s', (_, headlineOf) => {
    const [first, second] = [1, 2].map((number) => `${headlineOf(number)}<p>${SUMMARY}</p>`);
    open('https://gates.example/', `<main>${first}<form><p>${PARAGRAPH}</p></form><div class="newsletter-signup"><p>${PARAGRAPH}</p></div>${second}<hr><p>${PARAGRAPH}</p></main>`);
    expect(postsIn().map(({ text }) => text)).toEqual([1, 2].map((number) => `The gate opens for the ${number}. time\n\n${SUMMARY}`));
  });

  test('a story may have headings in its text', () => {
    const [post] = listOf((number) => `<li><article><header><h1><a href="/stories/${number}">The gate opens for the ${number}. time</a></h1></header><div><h1>Rules</h1><p>${SUMMARY}</p></div><a href="/user/ada">ada</a> <time>2d</time></article></li>`);
    expect(post).toMatchObject({ author: 'ada', text: `The gate opens for the 1. time\n\n${SUMMARY}` });
  });

  test.each([
    ['one within a sentence', (/** @type {number} */ number) => `<li>The committee has <a href="/stories/${number}">agreed on a word for the handle</a> and on the date of its next meeting in the spring.</li>`],
    ['one that is only an address', (/** @type {number} */ number) => `<li><a href="/stories/${number}">https://gates.example/stories/${number}/and-how-it-began</a></li>`],
    ['"Read the full story"', (/** @type {number} */ number) => `<li><a href="/stories/${number}">Read the full story of the gate</a></li>`],
    ['one that a heading only mentions', (/** @type {number} */ number) => `<li><h3>What people say about their <a href="/topics/gates-${number}">gates</a></h3></li>`],
    ['one to all posts with a tag', (/** @type {number} */ number) => `<li><h3>Gates</h3><a href="/tagged/opens%20again%20${number}">#the gate opens again part ${number}</a></li>`],
    ['the long name of an author', (/** @type {number} */ number) => `<li><h3>Gates</h3><a rel="author" href="/gates-${number}">the gate opens again part ${number}</a></li>`],
    ['one to a board of a forum', (/** @type {number} */ number) => `<li><h3><a href="/forums/gates-and-fences.${number}/">Everything about gates and fences</a></h3></li>`],
    ['one to a category', (/** @type {number} */ number) => `<li><h3><a href="/c/gates/${number}">Everything about gates and fences</a></h3></li>`],
    ['one to a day', (/** @type {number} */ number) => `<li><h3><a href="/2026/11/0${number}/">All stories of this day in autumn</a></h3></li>`]
  ])('%s is no headline', (_, cardOf) => {
    expect(listOf(cardOf)).toEqual([]);
  });

  test.each([
    ['<p>By Ada Quill</p>', 'Ada Quill'],
    ['<p>By Ada Quill and Ben Thistle, 3 November</p>', 'Ada Quill'],
    ['<p>posted 12 hours ago by Ada Quill</p>', 'Ada Quill'],
    ['<p>[Gates] Posted Nov 3, 2026 17:30 UTC (Tue) by Ada Quill</p>', 'Ada Quill'],
    ['<p><em class="byline">By </em><span class="byline">Ada Quill</span></p>', 'Ada Quill'],
    ['<a href="/people/ada"><img src="/ada.png" alt="Ada Quill\'s avatar"></a>', 'Ada Quill'],
    ['<a href="/people/ada"><img src="/ada.png" alt="Author\'s avatar"></a>', ''],
    ['<a href="/user/ada" title="ada"><span class="avatar" title="ada">A</span></a>', 'ada'],
    ['<a href="/u/ada"><span class="Avatar">A</span></a> <span class="username">ada</span>', 'ada'],
    ['<a href="/u/ada"><img src="/ada.png"></a> <a href="/u/ada" style="display: none">Ada Quill</a>', 'Ada Quill'],
    ['<a href="/u/ada">Ada - a ghost in her own garden</a>', 'Ada - a ghost in her own garden'],
    ['<a href="/~gates">~gates</a> <a href="/user/ada">ada</a>', 'ada'],
    ['<a href="https://far.example/@ada">@ada</a>', ''],
    ['<p>By the end of the year it will be open every day.</p>', ''],
    ['<span class="authority">Town of Gates</span>', '']
  ])('%s: "%s"', (html, author) => {
    expect(listOf((number) => `<li><h3><a href="/stories/${number}">The gate opens for the ${number}. time</a></h3>${html}</li>`).map((post) => post.author)).toEqual([author, author]);
  });
});

describe('a post has the words of one person', () => {
  test.each([
    ['the title of a group', '<span class="user-title user-title--team"><a class="user-group trigger-group-card" data-group-card="team" href="/g/team">team</a></span>'],
    ['the title of a group with an address of its own', '<span class="user-title"><a href="/about/the-people-who-help">The people who help here</a></span>'],
    ['a rank', '<a class="rank-title" href="/help/ranks">Keeper of the Gate</a>'],
    ['a badge', '<a class="badge badge--title" href="/badges/12/first-like">First like of a post</a>'],
    ['a badge in a line of its own', '<div class="user_title"><a href="/badges/12/first-like">First like of a post</a></div>'],
    ['a group', '<div class="member-title"><a href="/groups/keepers-of-the-gate">Keepers of the gate</a></div>'],
    ['a heading that leads to a group', '<h4><a href="/groups/keepers-of-the-gate">Keepers of the gate</a></h4>']
  ])('%s beside the name of an author is no headline, and not the address of a post', (_, title) => {
    const posts = openFixture('forum-topic', (html) => html.replaceAll(/<span class="first username">.*?<\/span>/g, `$&${title}`));
    expect(shown(postsIn())).toEqual(posts);
  });

  test.each([
    ['in a folder of the site', '/community/profile/12-ada-quill/'],
    ['in a folder, with a number', '/forum/members/ada-quill.12/'],
    ['as a file', '/member.php?u=12'],
    ['as a file in a folder', '/board/memberlist.php?mode=viewprofile&amp;u=12'],
    ['as a question to the one file of a site', '/index.php?action=profile;u=12'],
    ['as a path behind the one file of a site', '/index.php?members/ada-quill.12/']
  ])('a name in a heading is no headline, when the page of the person stands %s', (_, profile) => {
    const answer = (/** @type {number} */ number, /** @type {string} */ name, /** @type {string} */ text) => `<div class="post"><div class="poster"><h4><a href="${profile.replace('ada-quill', name).replace('12', String(number))}" title="View the profile of ${name}">${name}</a></h4></div>
      <div class="postarea"><a href="/topic/7#msg${number}" title="Reply #${number} - November 2, 2026, 10:12">#${number}</a><div class="inner">${text}</div></div></div>`;
    open('https://board.example/topic/7', `<main><h1>Gates</h1><div id="forumposts">${answer(1, 'ada-quill', PARAGRAPH)}${answer(2, 'ben-thistle', 'I have the key.')}${answer(3, 'cleo-marsh', `${PARAGRAPH} ${PARAGRAPH}`)}</div></main>`);
    expect(postsIn()).toMatchObject([
      { author: 'ada-quill', url: 'https://board.example/topic/7', text: `Gates\n\n${PARAGRAPH}` },
      { author: 'ben-thistle', url: 'https://board.example/topic/7#msg2', text: 'I have the key.' },
      { author: 'cleo-marsh', url: 'https://board.example/topic/7#msg3', text: `${PARAGRAPH} ${PARAGRAPH}` }
    ]);
  });

  test('the number of another post in the words of an answer is not its address', () => {
    const answer = (/** @type {number} */ number, /** @type {string} */ name, /** @type {string} */ text) => `<div class="post"><a href="/user/${name}">${name}</a> <time>3 Nov</time> <a href="/post/${number}">#${number}</a><p>${text}</p></div>`;
    open('https://board.example/topic/7', `<main><h1>Gates</h1><div>${answer(4, 'ada-quill', 'As <a href="/post/1">#1</a> says, the key hangs in the shed.')}${answer(5, 'ben-thistle', '<a href="/post/1">#1</a> has it.')}</div></main>`);
    expect(postsIn()).toMatchObject([
      { author: 'ada-quill', url: 'https://board.example/post/4', text: 'As #1 says, the key hangs in the shed.' },
      { author: 'ben-thistle', url: 'https://board.example/post/5', text: '#1 has it.' }
    ]);
  });

  /** Where a page says that its main part begins. */
  const MAIN = {
    'nowhere': '',
    'around everything': '<div id="main-outlet"',
    'around the posts': '<section class="topic-area"',
    'on the posts': '<div class="post-stream"'
  };
  const TOPIC = 'https://talk.gates.example/t/which-gate-is-yours/7';
  const OPENED = ['', '/1', '/3', '/41', '?page=3'].flatMap((place) => ['', TOPIC, `${TOPIC}?page=3`].flatMap((canonical) => Object.keys(MAIN).map((main) => ({ place, canonical, main }))));

  test.each(OPENED)('a discussion that is opened at "$place", with the canonical address "$canonical" and a main part $main', ({ place, canonical, main }) => {
    const posts = openFixture('forum-topic', (html) => html
      .replace('</title>', `$&${canonical && `<link rel="canonical" href="${canonical}">`}`)
      .replace(MAIN[main] || 'nothing', `${MAIN[main]} role="main"`), `${TOPIC}${place}`);
    expect(shown(postsIn())).toEqual(posts);
  });

  test.each(OPENED)('later answers only, opened at "$place", with the canonical address "$canonical" and a main part $main', ({ place, canonical, main }) => {
    const posts = openFixture('forum-topic', (html) => html
      .replaceAll(/yours\/7\/(\d)"/g, (_, number) => `yours/7/${Number(number) + 38}"`)
      .replace('</title>', `$&${canonical && `<link rel="canonical" href="${canonical}">`}`)
      .replace(MAIN[main] || 'nothing', `${MAIN[main]} role="main"`), `${TOPIC}${place}`);
    const [first, ...others] = posts.map((post, i) => ({ ...post, url: `${TOPIC}/${39 + i}` }));
    expect(shown(postsIn())).toEqual([{ ...first, text: first.text.replace('Which gate is yours?\n\n', '') }, ...others]);
  });

  test('a topic whose title leads to an address of another kind', () => {
    const [first, second] = openFixture('forum-classic', (html) => html, 'https://board.oldradios.example/viewtopic.php?p=5002');
    // The headline of the answer leads to the page itself. It repeats that of the topic.
    expect(shown(postsIn())).toEqual([first, { ...second, text: second.text.replace('Re: Which valve is this?\n\n', '') }]);
  });

  /** What people say below a story. @param {string} tag @param {string} name */
  const answersIn = (tag, name) => `<div class="${name}">${['ben', 'cleo'].map((author) => `<${tag} class="answer"><a href="/u/${author}">${author}</a> <time>3 Nov</time><p>${author} has never been behind that gate, and says so to everybody.</p></${tag}>`).join('')}</div>`;
  const storyOf = (/** @type {number} */ number) => `<h2><a href="/stories/${number}">The gate of house ${number}</a></h2>`;

  test.each([
    ['in a card', (/** @type {number} */ number, /** @type {string} */ answers) => `<article class="card"><div class="head">${storyOf(number)}<p><a href="/u/ada">ada</a> <time>2 Nov</time></p></div><p>${PARAGRAPH}</p>${answers}</article>`],
    ['in a card without boxes', (/** @type {number} */ number, /** @type {string} */ answers) => `<article class="card">${storyOf(number)}<p><a href="/u/ada">ada</a> <time>2 Nov</time></p><p>${PARAGRAPH}</p>${answers}</article>`],
    ['without a card', (/** @type {number} */ number, /** @type {string} */ answers) => `${storyOf(number)}<p><a href="/u/ada">ada</a> <time>2 Nov</time></p><p>${PARAGRAPH}</p>${answers}`]
  ])('what others say below the story of a feed is not part of it: %s', (_, card) => {
    for (const answers of [answersIn('div', 'answers'), answersIn('section', 'below')]) {
      open('https://gates.example/', `<main><div class="feed">${card(1, answers)}${card(2, '')}${card(3, answers)}</div></main>`);
      const read = postsIn();
      expect(read.filter(({ author }) => author === 'ada')).toMatchObject([1, 2, 3].map((number) => ({ url: `https://gates.example/stories/${number}`, text: `The gate of house ${number}\n\n${PARAGRAPH}` })));
      expect(read.filter(({ text, author }) => text.includes('has never been') && !text.startsWith(author))).toEqual([]);
    }
  });

  test.each([
    ['as an article', '<meta property="og:type" content="article">'],
    ['as a discussion', '<script type="application/ld+json">{ "@type": "DiscussionForumPosting", "headline": "Gates", "author": { "@type": "Person", "name": "ada" } }</script>'],
    ['as nothing at all', '']
  ])('a discussion that writes its dates in plain words, and calls itself %s, is no article', (_, head) => {
    const answer = (/** @type {string} */ author, /** @type {number} */ day) => `<table class="post"><tr><td class="info"><a class="bigusername" href="member.php?u=${day}">${author}</a><div>Joined: May 2019</div></td><td class="words"><div>${day} November, 10:12</div><p>${PARAGRAPH} ${author} said so.</p><p>${PARAGRAPH}</p></td></tr></table>`;
    open('https://board.example/showthread.php?t=7', `<head><title>Gates</title>${head}</head><body><h1>Gates</h1><div id="posts">${['ada', 'ben', 'cleo', 'ada', 'dora', 'ben', 'cleo', 'ada'].map((author, i) => answer(author, i + 1)).join('')}</div></body>`);
    expect(postsIn().filter(({ text }) => new Set(text.match(/\w+(?= said so)/g)).size > 1)).toEqual([]);
  });

  test.each([
    ['with an address that says nothing', '<h1><a class="fancy-title" href="/topics/which-gate">Which gate is yours?</a></h1>'],
    ['on another site', '<h1><a class="fancy-title" href="https://gates.example/stories/which-gate">Which gate is yours?</a></h1>'],
    ['that is no main one', '<h2 class="title"><a href="/topics/which-gate">Which gate is yours?</a></h2><h3><a href="/t/rust-on-hinges/9">Rust on hinges</a></h3>']
  ])('a title %s never brings several people into one post', (_, title) => {
    const posts = openFixture('forum-topic', (html) => html.replace(/<h1>.*?<\/h1>/, title).replace(/<title>.*?<\/title>/, '<title>Gate Talk</title>'), `${TOPIC}/41`);
    const read = postsIn();
    for (const { author, text } of posts.slice(1)) expect(read.filter((post) => post.text.includes(text))).toMatchObject([{ author }]);
    expect(read.filter((post) => post.text.includes('Mine is behind the bakery'))).toMatchObject([{ author: 'ben' }]);
    expect(read.filter((post) => /bakery/.test(post.text) && /Green/.test(post.text))).toEqual([]);
  });
});

describe('a discussion, whatever it calls itself', () => {
  const isDiscussion = ' itemscope itemtype="https://schema.org/DiscussionForumPosting"';

  test('NodeBB: a topic that says nothing but that it is an article', () => {
    const posts = openFixture('forum-nodebb', (html) => html.replace(isDiscussion, ''));
    expect(shown(postsIn())).toEqual(posts);
  });

  test('NodeBB: a post that is repeated above its answer stays one post', () => {
    const posts = openFixture('forum-nodebb', (html) => html.replace('id="2"></a>', `$&
      <div component="post/parent" data-parent-pid="401" class="btn btn-ghost btn-sm"><div class="d-flex gap-2"><div class="d-flex"><a href="/user/noor-hale"><img class="avatar" title="Noor Hale" src="/avatars/noor.png" alt="Noor Hale"></a> <a class="fw-semibold" href="/user/noor-hale">Noor Hale</a></div>
      <a href="/post/401" class="text-muted timeago hidden" title="2 Nov 2026, 10:00">2 Nov 2026, 10:00</a></div><div component="post/parent/content" class="text-muted line-clamp-1"><p>Mine are from 1920 and sound like a goose. Which oil do you use, and how often?</p></div></div>`));
    expect(shown(postsIn())).toEqual([posts[0], posts[0], ...posts.slice(1)]);
  });

  test.each(['d-flex', 'last'])('NodeBB: the last answer in a list of topics is not from the author of the topic (a box named %s)', (box) => {
    const topic = (/** @type {number} */ number, /** @type {string} */ author, /** @type {string} */ last, /** @type {string} */ words) => `<li component="category/topic" class="category-item">
      <div class="d-flex"><a class="avatar-tooltip" href="/user/${author}" title="${author}"><img class="avatar" alt="${author}" src="/avatars/${author}.png"></a><div><h3 component="topic/header" class="title"><a href="/topic/${number}/gate">The gate of house ${number}</a></h3><a class="timeago" href="/topic/${number}/gate" title="2 Nov 2026, 10:00">2 Nov 2026, 10:00</a></div></div>
      <div class="${box}"><div class="meta teaser"><div class="lastpost"><div><a class="avatar-tooltip" href="/user/${last}" title="${last}"><img class="avatar" alt="${last}" src="/avatars/${last}.png"></a> <a class="permalink timeago" href="/topic/${number}/gate/9" title="3 Nov 2026, 10:00">3 Nov 2026, 10:00</a></div><div class="post-content">${words}</div></div></div></div></li>`;
    open('https://talk.hinges.example/category/4/workshop', `<main><ul component="category">${topic(1, 'ada', 'ben', `${PARAGRAPH} So says ben.`)}${topic(2, 'cleo', 'ada', 'Yes.')}${topic(3, 'ben', 'ben', `${PARAGRAPH} So says ben.`)}</ul></main>`);
    const read = postsIn();
    expect(read.filter(({ text }) => text.includes('The gate of house'))).toMatchObject([
      { author: 'ada', url: 'https://talk.hinges.example/topic/1/gate', text: 'The gate of house 1' },
      { author: 'cleo', url: 'https://talk.hinges.example/topic/2/gate', text: 'The gate of house 2' },
      { author: 'ben', url: 'https://talk.hinges.example/topic/3/gate' }
    ]);
    expect(read.filter(({ text, author }) => text.includes('So says ben') && author !== 'ben')).toEqual([]);
  });

  /** @param {string} name @param {number} [length] */
  const answersOf = (name, length = 3) => `<div class="${name}">${['ada', 'ben', 'cleo'].map((author) => replyOf({ author, text: Array(length).fill(PARAGRAPH).join(' '), id: `answer-${author}` })).join('')}</div>`;
  const signed = '<p class="meta">By <a href="/u/dora">dora</a></p>';

  test.each([
    ['answers below a note', `<h1>Gates</h1><p>${PARAGRAPH}</p>${answersOf('stream')}`],
    ['answers above a note', `<h1>Gates</h1>${answersOf('stream', 1)}<div class="note">${TEXT}${TEXT}</div>`],
    ['answers below the rules of the forum, which stand above the title', `<div class="rules"><p><a href="/u/dora">dora</a></p>${TEXT}${TEXT}</div><h1>Gates</h1>${answersOf('stream', 1)}`]
  ])('%s are read, although the page calls itself an article', (_, main) => {
    open('https://board.example/t/7', `<head>${PUBLISHED}</head><main>${main}</main>`);
    expect(postsIn()).toMatchObject(['ada', 'ben', 'cleo'].map((author) => ({ author, url: `https://board.example/t/7#answer-${author}` })));
  });

  test.each([
    ['signed', `<h1>Gates</h1>${signed}${TEXT}${answersOf('stream')}`, PUBLISHED],
    ['signed, and says nothing about itself', `<h1>Gates</h1><article>${signed}${TEXT}</article>${answersOf('stream')}`, ''],
    ['long', `<h1>Gates</h1>${TEXT.repeat(9)}${answersOf('stream', 20)}`, PUBLISHED],
    ['longer than what others say about it', `<h1>Gates</h1>${TEXT.repeat(2)}${answersOf('stream', 1)}`, PUBLISHED],
    ['short, with a box for comments', `<h1>Gates</h1>${TEXT}${answersOf('comments')}`, PUBLISHED]
  ])('an article stays one, when it is %s', (_, main, head) => {
    open('https://gates.example/stories/7', `<head>${head}</head><main>${main}</main>`);
    const read = postsIn();
    expect(read).toHaveLength(1);
    expect(read[0].text).toMatch(/^Gates\n\nNobody had opened the gate/);
    expect(read[0].url).toBe('https://gates.example/stories/7');
  });
});

describe('the page of a post that has a title', () => {
  const comment = (/** @type {string} */ author) => `<li class="answer"><article><div><a class="person" href="/u/${author}">${author}</a> <span class="moment-time">1 hour ago</span></div><div class="content"><p>${author} would never open that gate. ${PARAGRAPH}</p></div></article></li>`;
  const page = (/** @type {string} */ link, /** @type {string} */ box) => `<head><title>Which gate is yours? - Gate Chatter</title></head><main><div class="post"><div class="post-listing"><article>
    <h1><a href="${link}">Which gate is yours?</a></h1><div><a class="person" href="/u/ada">ada</a> to <a href="/c/gates">Gates</a> · <time>17 hours ago</time></div></article></div>
    <div class="alert">You must <a href="/login">log in</a> or <a href="/signup">register</a> to comment.</div><ul class="${box}">${comment('ben')}${comment('cleo')}</ul></div></main>`;

  test.each([
    ['a picture', '/pictures/image/9682066f.png', 'comments'],
    ['another site', 'https://gates.example/stories/12', 'comments'],
    ['a picture, and no box is named after the comments', '/pictures/image/9682066f.png', 'list'],
    ['another site, and no box is named after the comments', 'https://gates.example/stories/12', 'list']
  ])('has the address of the page and only its own words, where the title leads to %s', (_, link, box) => {
    open('https://chatter.example/post/63652586', page(link, box));
    expect(postsIn()).toMatchObject([{ url: 'https://chatter.example/post/63652586', author: 'ada', text: 'Which gate is yours?' }]);
  });
});

describe('what stands around the words of a post', () => {
  const status = (/** @type {number} */ number, /** @type {string} */ author, /** @type {string} */ html, above = '') => `<article class="status">${above}<header><a href="/@${author}"><strong>${author}</strong></a> <a href="/@${author}/${number}"><time datetime="2026-11-02">2 Nov</time></a><div class="badge"><span>Pinned</span></div></header><div class="content">${html}</div></article>`;

  test('who has passed it on, a badge, and what kind of picture it shows', () => {
    const boosted = '<div class="prepend"><span><a href="/@dora"><bdi>dora</bdi></a> boosted <time datetime="2026-11-03">1h</time></span></div>';
    open('https://pond.example/@dora', `<main>${status(1, 'ada', '<p>The gate is open.</p><div class="gallery"><div class="gallery__badges"><span>GIF</span></div></div>', boosted)}${status(2, 'dora', `<p>${PARAGRAPH}</p>`)}</main>`);
    expect(postsIn()).toMatchObject([
      { author: 'ada', url: 'https://pond.example/@ada/1', text: 'The gate is open.' },
      { author: 'dora', url: 'https://pond.example/@dora/2', text: PARAGRAPH }
    ]);
  });

  test('a post that is only a link has the words of the link, and one that is only an address has none', () => {
    open('https://pond.example/@dora', `<main>${status(1, 'ada', '<p><a href="https://gates.example/stories/12">The gate opens for the first time in years</a></p>')}${status(2, 'dora', '<p><a href="https://gates.example/stories/12">https://gates.example/stories/12</a></p>')}${status(3, 'ben', '<p>Who has the key?</p>')}</main>`);
    expect(postsIn().map(({ author, text }) => ({ author, text }))).toEqual([{ author: 'ada', text: 'The gate opens for the first time in years' }, { author: 'ben', text: 'Who has the key?' }]);
  });
});

test.each([
  ['Dec 11, 2026 - ', 'The gate opens for the first time'],
  ['2026年12月11日 » ', '科技爱好者周刊：大门第一次打开了'],
  ['11.12.2026: ', 'Das Tor geht zum ersten Mal auf']
])('a list that begins every line with a date like "%s" is a list of stories', (date, title) => {
  open('https://gates.example/', `<main><article class="entry"><h2><a href="/stories/9">The newest story of all of them</a></h2><p>${PARAGRAPH}</p></article><div class="older"><h3>Older</h3><ul>${[1, 2, 3].map((number) => `<li><span>${date}</span><a href="/stories/${number}">${title} ${number}</a></li>`).join('')}</ul></div></main>`);
  const [newest, ...older] = postsIn();
  expect(newest).toMatchObject({ url: 'https://gates.example/stories/9', text: `The newest story of all of them\n\n${PARAGRAPH}` });
  expect(older.map(({ url }) => url)).toEqual([1, 2, 3].map((number) => `https://gates.example/stories/${number}`));
});

describe('Flarum, where the author and the date of a post stand in a list', () => {
  test('every answer is read, however short', () => {
    const posts = openFixture('forum-flarum');
    const read = postsIn();
    expect(shown(read)).toEqual(posts);
    expect(new Set(read.map(({ key }) => key)).size).toBe(posts.length);
  });

  test('also when the answers come later', () => {
    const posts = openFixture('forum-flarum');
    const stream = document.querySelector('.PostStream');
    const items = Array.from(stream.children);
    items.forEach((item) => item.remove());
    expect(postsIn()).toEqual([]);
    const found = items.flatMap((item) => {
      stream.append(item);
      return Array.from(everywhere.find(item));
    });
    expect(shown(readAll(found))).toEqual(posts);
  });

  test('a post that its author is changing is not read, and the others are', () => {
    const posts = openFixture('forum-flarum', (html) => html.replace('<p>With nail polish.</p>', '<p>DRAFT of a better answer, which nobody else can see.</p>').replaceAll('class="CommentPost Post"', '$& aria-busy="true"'));
    expect(shown(postsIn())).toEqual(posts.slice(0, 1));
  });

  test('an answer that somebody is writing is not read', () => {
    const posts = openFixture('forum-flarum', (html) => html.replace(/<article class="Post ReplyPlaceholder".*?<\/article>/, `<article class="Post CommentPost editing" aria-busy="true"><div class="Post-container"><div class="Post-side"><a href="/u/me"><img class="Avatar Post-avatar" alt=""></a></div><div class="Post-main">
      <header class="Post-header"><div class="PostUser"><h2 class="PostUser-name"><a href="/u/me"><span class="username">me</span></a></h2></div> <time datetime="2026-11-22T10:00:00+00:00">now</time></header><div class="Post-body"><p>DRAFT of an answer, which nobody else can see.</p></div></div></div></article>`));
    expect(shown(postsIn())).toEqual(posts);
  });
});

describe('the author of an article', () => {
  const byline = '<p>By <a href="/u/ada">Ada Quill</a></p>';
  const facts = (/** @type {object} */ author) => JSON.stringify({ '@graph': [{ '@type': 'WebSite' }, { '@type': ['NewsArticle'], author }] });

  test.each([
    ['the one a page tells search engines, if it shows this name', facts([{ '@type': 'Person', name: 'Ada Quill', url: 'https://gates.example/u/ada' }]), '<a class="byline" href="/follow">Follow this story</a><p>Ada Quill</p>'],
    ['the one above the text, if the page tells them a name that nobody can see', facts({ '@type': 'Person', name: 'admin' }), byline],
    ['the one above the text, if the page tells them only who prints it', facts({ '@type': 'Organization', name: 'Gate News' }), `${byline}<p>Gate News</p>`],
    ['the one above the text, if the page tells them the same name without an address', facts({ '@type': 'Person', name: 'Ada Quill' }), byline],
    ['the one above the text, if what it tells them is broken', '{"@type": "NewsArticle", "author": }', byline]
  ])('%s', (_, told, above) => {
    open('https://gates.example/stories/1', `<head><script type="application/ld+json">${told}</script></head><main><article><h1>The gate opens again</h1>${above}${TEXT}</article></main>`);
    expect(postsIn()).toMatchObject([{ author: 'Ada Quill', authorUrl: 'https://gates.example/u/ada' }]);
  });

  /** What pages write where a list of objects should be. */
  const ADA = { '@type': 'Person', name: 'Ada Quill', url: 'https://gates.example/u/ada' };
  const ARTICLE = { '@type': 'NewsArticle', author: ADA };
  test.each([
    ['null', null, ''],
    ['a number, a word and null in a list', [7, 'NewsArticle', null, ARTICLE], 'Ada Quill'],
    ['lists of lists', [[[null, [ARTICLE]]]], 'Ada Quill'],
    ['a graph that is null', { '@graph': null }, ''],
    ['nulls and lists in a graph', { '@graph': [null, 3, 'WebSite', [ARTICLE]] }, 'Ada Quill'],
    ['a graph in a graph', { '@graph': [{ '@graph': [ARTICLE] }] }, 'Ada Quill'],
    ['a page about an article', { '@type': 'WebPage', mainEntity: ARTICLE }, 'Ada Quill'],
    ['a type that is null', { '@type': null, author: ADA }, ''],
    ['a type that is a number', { '@type': 7, author: ADA }, ''],
    ['types in a list of lists', { '@type': [null, ['NewsArticle']], author: ADA }, 'Ada Quill'],
    ['an author that is null', { ...ARTICLE, author: null }, ''],
    ['an author that is a number', { ...ARTICLE, author: 7 }, ''],
    ['an author that is only a name', { ...ARTICLE, author: 'Ada Quill' }, 'Ada Quill'],
    ['an author that is a list of lists', { ...ARTICLE, author: [null, [[null, ADA]]] }, 'Ada Quill'],
    ['a name that is null', { ...ARTICLE, author: { ...ADA, name: null } }, ''],
    ['a name that is a number', { ...ARTICLE, author: { ...ADA, name: 7 } }, ''],
    ['a name that is an object', { ...ARTICLE, author: { ...ADA, name: { '@value': 'Ada' } } }, ''],
    ['a name that is a list', { ...ARTICLE, author: { ...ADA, name: [null, 'Ada Quill'] } }, 'Ada Quill'],
    ['a name that is an address', { ...ARTICLE, author: [{ '@type': 'Person', name: 'https://pond.example/ada' }, ADA] }, 'Ada Quill'],
    ['an address that is a number', { ...ARTICLE, author: { ...ADA, url: 7 } }, 'Ada Quill'],
    ['an address that is an object', { ...ARTICLE, author: { ...ADA, url: { '@id': 'https://gates.example/u/ada' } } }, 'Ada Quill']
  ])('an article is read, although it tells search engines %s', (_, told, author) => {
    open('https://gates.example/stories/1', `<head><script type="application/ld+json">${JSON.stringify(told)}</script></head><main><article><h1>The gate opens again</h1>${TEXT}</article></main>`);
    expect(postsIn()).toMatchObject([{ author, text: `The gate opens again\n\n${PARAGRAPH}\n\n${PARAGRAPH}` }]);
  });

  test('the one a page gives itself, if this name is above the text and the one for search engines is nowhere', () => {
    const told = (/** @type {string} */ name) => `<head><meta name="author" content="Ada Quill"><script type="application/ld+json">${facts({ '@type': 'Person', name })}</script></head>`;
    const page = (/** @type {string} */ name, /** @type {string} */ above) => `${told(name)}<main><article><h1>The gate opens again</h1>${above}${TEXT}</article></main>`;
    open('https://gates.example/stories/1', page('Gates staff reporter', '<p>Ada Quill</p>'));
    expect(postsIn()).toMatchObject([{ author: 'Ada Quill' }]);
    open('https://gates.example/stories/2', page('Ben Thistle', ''));
    expect(postsIn()).toMatchObject([{ author: 'Ben Thistle' }]);
  });

  test.each([
    ['its name in a box of facts', '<table class="infobox vcard"><caption class="infobox-title fn">Garden gate</caption><tr><th>Made of</th><td>wood, iron, patience and a great deal of paint</td></tr></table>'],
    ['its name in a box without a table', '<div class="facts vcard"><div class="fn org">Garden gate</div></div>'],
    ['its name with a link', '<div class="facts vcard"><a class="fn org" href="/wiki/Garden">Garden gate</a></div>'],
    ['its place', '<span id="coordinates">Coordinates: <span class="vcard"><a class="external fn" href="https://maps.example/?at=40N100W">40°N 100°W</a></span></span>']
  ])('not what an article is about: %s', (_, facts) => {
    open('https://wiki.example/wiki/Gate', `<head>${PUBLISHED}</head><main><h1>Gate</h1><div>${facts}${TEXT}</div></main>`);
    const [read, ...others] = postsIn();
    expect(others).toEqual([]);
    expect(read).toMatchObject({ author: '', authorUrl: '' });
    expect(read.text).toMatch(/^Gate\n\nNobody had opened/);
  });

  test.each([
    ['beside the text', `<article class="hentry"><h1>The gate opens again</h1><address class="vcard"><a class="fn" href="/u/ada">Ada Quill</a></address>${TEXT}</article>`],
    ['in a box for the author', `<article><h1>The gate opens again</h1><p class="author"><a class="fn" href="/u/ada">Ada Quill</a></p>${TEXT}</article>`]
  ])('the one with a card of their own %s', (_, article) => {
    open('https://gates.example/stories/1', `<main>${article}</main>`);
    expect(postsIn()).toMatchObject([{ author: 'Ada Quill', authorUrl: 'https://gates.example/u/ada' }]);
  });

  test('not the first words of a text that begins with "By"', () => {
    const beginning = 'By 1950 the gate had been closed for so long that even the oldest people of the town could not say who had the key, or whether there was one.';
    open('https://gates.example/stories/1', `<main><article><h1>The gate opens again</h1><p>${beginning}</p>${TEXT}</article></main>`);
    expect(postsIn()).toMatchObject([{ author: '', text: `The gate opens again\n\n${beginning}\n\n${PARAGRAPH}\n\n${PARAGRAPH}` }]);
  });
});

describe('the beginning of an article', () => {
  const ROWS = '<tr><th>Motto</th><td>The gate that opens first closes last of all</td></tr><tr><th>Area</th><td>105.4 square kilometres in the old town and 2,853 with all the villages around it</td></tr>';
  const CAPTION = 'The gate in the morning light, seen from the bakery on the other side.';
  const article = (/** @type {string} */ html) => {
    open('https://wiki.example/wiki/Gate', `<head>${PUBLISHED}</head><main><h1>Gate</h1><div class="text">${html}</div></main>`);
    return postsIn().map(({ text }) => text);
  };

  test.each([
    ['rows of facts', `<table class="summary">${ROWS}</table>`],
    ['rows of facts with paragraphs in them', `<table class="summary">${ROWS}<tr><td><p>It was painted green in the spring of last year.</p></td></tr></table>`],
    ['what a picture shows', `<figure><img src="/gate.jpg"><figcaption>${CAPTION}</figcaption></figure>`],
    ['what a picture shows, in a paragraph', `<div class="image"><img src="/gate.jpg"><div class="caption"><p>${CAPTION}</p></div></div>`],
    ['a line about the page, rows of facts and what a picture shows', `<p>8 minutes to read</p><table>${ROWS}</table><figure><img src="/gate.jpg"><figcaption>${CAPTION}</figcaption></figure>`]
  ])('is its first paragraph, and not %s', (_, above) => {
    expect(article(`${above}${TEXT}`)).toEqual([`Gate\n\n${PARAGRAPH}\n\n${PARAGRAPH}`]);
    expect(article(`${above}${PARAGRAPH}<br><br>${PARAGRAPH}`)).toEqual([`Gate\n\n${PARAGRAPH}\n\n${PARAGRAPH}`]);
  });

  test('what stands below the first paragraph stays', () => {
    const [text] = article(`<p>${PARAGRAPH}</p><table>${ROWS}</table><p>${PARAGRAPH}</p><figure><img src="/gate.jpg"><figcaption>${CAPTION}</figcaption></figure>`);
    expect(text.split('\n').filter(Boolean)).toEqual(['Gate', PARAGRAPH, expect.stringMatching(/^Motto ?The gate that opens first/), expect.stringMatching(/^Area ?105\.4 square kilometres/), PARAGRAPH, CAPTION]);
  });

  test.each([
    ['rows', `<table>${ROWS}</table><p>The old town and its gate are open to everybody.</p>`, /^Gate\n\nMotto ?The gate that opens first/],
    ['pictures', `<figure><img src="/gate.jpg"><figcaption>${CAPTION}</figcaption></figure>`.repeat(2) + '<p>More of them will follow in the next days.</p>', /^Gate\n\nThe gate in the morning light/]
  ])('a page that has little else than %s keeps them', (_, html, beginning) => {
    expect(article(html)).toEqual([expect.stringMatching(beginning)]);
  });

  test('a page may stand in a table as a whole', () => {
    open('https://wiki.example/wiki/Gate', `<head>${PUBLISHED}</head><table><tr><td><a href="/">Home</a></td><td><h1>Gate</h1><table>${ROWS}</table>${TEXT}</td></tr></table>`);
    expect(postsIn()).toMatchObject([{ text: `Gate\n\n${PARAGRAPH}\n\n${PARAGRAPH}` }]);
  });

  test('its first letter may be a large one beside the first lines', () => {
    expect(article(`<p><span style="float: left; display: block">N</span>${PARAGRAPH.slice(1)}</p><p>${PARAGRAPH}</p>`)).toEqual([`Gate\n\n${PARAGRAPH}\n\n${PARAGRAPH}`]);
  });
});

describe('languages in which one character says as much as a syllable or a word', () => {
  const LANGUAGES = {
    English: { name: 'Ada Quill', title: 'I went to a lighthouse in the north', lines: ['Yesterday I went to the lighthouse in the snow.', 'The sea was very rough and grey all day long.', 'The keeper told me about the night of the great storm.', 'Three ships never came back from the sea that night.'], answers: ['I like this very much, thank you.', 'Where can one buy it?', 'Too expensive for me.'], stories: ['A new bridge opens in the harbour today', 'The oldest bakery of the town closes', 'Snow is expected on the coast tonight'] },
    Japanese: { name: '佐藤花子', title: '北海道の灯台へ行ってきました', lines: ['昨日は雪の中、灯台へ行きました。', '海は一日中とても荒れていて灰色でした。', '灯台守のおじいさんに嵐の夜の話を聞きました。', 'その夜、船が三隻、海から帰らなかったそうです。'], answers: ['とても好きです、ありがとう。', 'どこで買えますか？', '私には高すぎます。'], stories: ['港に新しい橋が今日開通', '町で一番古いパン屋が閉店', '今夜は海岸で雪の予報'] },
    Chinese: { name: '王小明', title: '我去了北方的一座灯塔', lines: ['昨天我冒着大雪去了灯塔。', '海上整天风浪很大，天色灰暗。', '守灯塔的老爷爷给我讲了暴风雨之夜的故事。', '那天夜里有三艘船再也没有从海上回来。'], answers: ['我非常喜欢，谢谢你。', '在哪里可以买到？', '对我来说太贵了。'], stories: ['港口新桥今天正式开通', '全城最老的面包店关门', '今晚沿海地区预计有雪'] },
    Korean: { name: '김하나', title: '북쪽에 있는 등대에 다녀왔어요', lines: ['어제 눈 속에 등대에 갔습니다.', '바다는 하루 종일 거칠고 잿빛이었습니다.', '등대지기 할아버지가 폭풍우 치던 밤 이야기를 해 주셨습니다.', '그날 밤 배 세 척이 바다에서 돌아오지 못했답니다.'], answers: ['정말 마음에 들어요, 감사합니다.', '어디서 살 수 있나요?', '저한테는 너무 비싸요.'], stories: ['항구에 새 다리 오늘 개통', '마을의 가장 오래된 빵집 폐업', '오늘 밤 해안에 눈 예보'] }
  };
  const all = Object.entries(LANGUAGES);

  test.each(all.flatMap(([language, words]) => [[language, 'says that it is one', words, PUBLISHED], [language, 'only names its author', words, '']]))('a short article in %s that %s', (_, __, { name, title, lines }, head) => {
    open('https://north.example/2026/12/lighthouse.html', `<head><title>${title}</title>${head}</head><main><article><h1>${title}</h1><p class="byline"><a rel="author" href="/u/1">${name}</a></p>${lines.map((line) => `<p>${line}</p>`).join('')}</article></main>`);
    expect(postsIn()).toMatchObject([{ author: name, text: [title, ...lines].join('\n\n') }]);
  });

  test.each(all)('a story in %s, with its summary', (_, { stories, lines }) => {
    open('https://north.example/', `<main>${stories.map((title, i) => `<article class="entry"><h2><a href="/stories/${i}">${title}</a></h2><p>${lines[i]}</p></article>`).join('')}</main>`);
    expect(postsIn().map(({ text }) => text)).toEqual(stories.map((title, i) => `${title}\n\n${lines[i]}`));
  });

  test.each(all)('a list of links in %s', (_, { stories }) => {
    open('https://north.example/', `<main><ul>${stories.map((title, i) => `<li><a href="/stories/${i}">${title}</a></li>`).join('')}</ul></main>`);
    expect(postsIn().map(({ text }) => text)).toEqual(stories);
  });

  test.each(all)('short answers in %s, each of them one post', (_, { name, title, answers }) => {
    const answer = (/** @type {string} */ text, /** @type {number} */ i) => `<li class="answer"><a class="author" href="/u/${i}">${name} ${i}</a> <a href="#c${i}"><time>${i + 1} h</time></a><div class="text">${text}</div></li>`;
    open('https://north.example/thread', `<head><title>${title}</title></head><main><h1>${title}</h1><ul>${answers.map(answer).join('')}</ul></main>`);
    expect(postsIn().map(({ author, text }) => ({ author, text }))).toEqual(answers.map((text, i) => ({ author: `${name} ${i}`, text })));
  });
});

describe('the address of a post', () => {
  const article = `<main><article><h1>The gate opens again</h1>${TEXT}</article></main>`;
  const canonical = (/** @type {string} */ address) => `<head><link rel="canonical" href="${address}"></head>${article}`;

  test('an article has the address its page gives itself', () => {
    open('https://gates.example/stories/1/print?session=8', canonical('https://gates.example/stories/1'));
    expect(postsIn()).toMatchObject([{ url: 'https://gates.example/stories/1' }]);
  });

  test.each([
    ['the front page of the site', 'https://gates.example/'],
    ['another site', 'https://copied-from.example/stories/1']
  ])('but not when that is %s', (_, address) => {
    open('https://gates.example/stories/1', canonical(address));
    expect(postsIn()).toMatchObject([{ url: 'https://gates.example/stories/1' }]);
  });

  test('nor when it was left over by the page before', () => {
    open('https://gates.example/stories/1', canonical('https://gates.example/stories/1'));
    postsIn();
    window.happyDOM.setURL('https://gates.example/stories/2');
    document.body.innerHTML = article.replace('again', 'for the second time');
    expect(postsIn(document.querySelector('main'))).toMatchObject([{ url: 'https://gates.example/stories/2' }]);
  });

  test('a link to another site has the address of its discussion here, when there is one', () => {
    const link = (/** @type {string} */ words, /** @type {string} */ more) => `<li><a class="title" href="https://far.example/${words.length}">${words}</a> ${more}</li>`;
    open('https://links.example/', `<main><ol>${link('Whales sing in another key this year', '<a href="/posts/51">12 comments</a>')}${link('A lighthouse is for sale again', '')}</ol></main>`);
    expect(postsIn().map(({ url }) => url)).toEqual(['https://links.example/posts/51', 'https://far.example/30']);
  });

  test('an answer without a page of its own is at its place in the thread', () => {
    open('https://board.example/t/7', `<main><div>${replyOf({ author: 'ada', text: 'Who has the key?', id: 'post-1' })}${replyOf({ author: 'ben', text: 'I do.', id: 'post-2' })}</div></main>`);
    expect(postsIn().map(({ url }) => url)).toEqual(['https://board.example/t/7#post-1', 'https://board.example/t/7#post-2']);
  });

  test('an answer does not have the address of a post on another site that it quotes', () => {
    const quote = '<blockquote>The hinge was my idea. <a href="https://far.example/status/9" title="2 Nov 2026, 10:00">2 Nov</a></blockquote>';
    open('https://board.example/t/7', `<main><div>${replyOf({ author: 'ada', text: 'Who has the key?', id: 'post-1' })}${replyOf({ author: 'ben', text: quote, id: 'post-2' })}</div></main>`);
    expect(postsIn().map(({ url }) => url)).toEqual(['https://board.example/t/7#post-1', 'https://board.example/t/7#post-2']);
  });

  test('links that lead nowhere do not keep the others from being read', () => {
    const broken = '<a href="http://">x</a> <a href="javascript:void(0)">x</a> <a class="author" href="https://%">Ada</a>';
    open('https://gates.example/', `<main><ul><li><h2><a href="/stories/1">The gate opens again</a></h2>${broken}</li><li>${broken}<h2><a href="/stories/2">Who has the key?</a></h2></li></ul></main>`);
    expect(postsIn()).toMatchObject([{ url: 'https://gates.example/stories/1', author: 'Ada' }, { url: 'https://gates.example/stories/2', author: 'Ada' }]);
  });
});

describe('what is on a page beside its posts', () => {
  const byline = '<div class="author-line">By <span class="byline"><a rel="author" href="/u/noor">Noor</a></span>, <time>2 Nov</time></div>';

  test.each([
    ['its head says so', PUBLISHED, 'div'],
    ['it is an article element', '', 'article'],
    ['it names its author', '', 'div']
  ])('comments below an article are neither posts nor part of it, if %s', (_, head, tag) => {
    const comments = `<section class="comments"><h2>2 comments</h2>${replyOf({ author: 'ada', text: PARAGRAPH })}${replyOf({ author: 'ben', text: PARAGRAPH })}</section>`;
    open('https://gates.example/stories/1', `<head>${head}</head><main><h1>The gate opens again</h1><${tag}>${byline}${TEXT}</${tag}>${comments}</main>`);
    expect(postsIn()).toMatchObject([{ author: 'Noor', text: `The gate opens again\n\n${PARAGRAPH}\n\n${PARAGRAPH}` }]);
    expect(add('.comments', replyOf({ author: 'cleo', text: PARAGRAPH }))).toEqual([]);
  });

  test('a short article stays one, however many other stories stand below it', () => {
    const links = [1, 2, 3, 4, 5, 6].map((number) => `<li><h3><a href="/stories/${number}0">Something else about gates, part ${number}</a></h3></li>`);
    open('https://gates.example/stories/1', `<main><article><h1>The gate opens again</h1>${TEXT}</article><ul>${links.join('')}</ul></main>`);
    expect(postsIn()).toMatchObject([{ url: 'https://gates.example/stories/1' }]);
  });

  test('an article about many things is one post, although each of them has a link', () => {
    const lamps = [1, 2, 3, 4].map((number) => `<h2><a href="https://lamps.example/${number}">The lamp that nobody can switch off, part ${number}</a></h2>${TEXT}`);
    open('https://gates.example/stories/1', `<head>${PUBLISHED}</head><main><h1>Four lamps for a dark garden</h1>${lamps.join('')}</main>`);
    const [article, ...others] = postsIn();
    expect(others).toEqual([]);
    expect(article.text.split('part').length).toBe(5);
  });

  test('a post with a heading of its own is one of several, and no article', () => {
    const post = (/** @type {string} */ name, /** @type {string} */ text) => `<div><article><header><a rel="author" href="/${name}">${name}</a><div>•</div><time>2d</time></header>${text}</article></div>`;
    open('https://pond.example/explore', `<main><div>${post('ada', '<h1>THE GATE IS OPEN!</h1><p>Bring biscuits.</p>')}${post('ben', `<p>${PARAGRAPH}</p>`)}${post('cleo', '<h1>Who has the key?</h1><p>Nobody knows.</p>')}</div></main>`);
    expect(postsIn().map(({ author, text }) => `${author}: ${text}`)).toEqual(['ada: THE GATE IS OPEN!\n\nBring biscuits.', `ben: ${PARAGRAPH}`, 'cleo: Who has the key?\n\nNobody knows.']);
  });

  test('the preview of a well-known editor is no post, although its field is not there', () => {
    const thread = `${replyOf({ author: 'ada', text: 'Who has the key?' })}${replyOf({ author: 'ben', text: 'I do.' })}`;
    open('https://board.example/t/7', `<main><h1>Gates</h1><div>${thread}</div><div class="wmd-preview">${replyOf({ author: 'me', text: 'DRAFT of an answer' })}</div></main>`);
    expect(postsIn().map(({ author }) => author)).toEqual(['ada', 'ben']);
  });

  test.each(['preview', 'wikiPreview', 'Composer_preview__3fa'])('what a page calls "%s", where somebody writes', async (name) => {
    const thread = `${replyOf({ author: 'ada', text: 'Who has the key?' })}${replyOf({ author: 'ben', text: 'I do.' })}`;
    const preview = `<div class="${name}">${replyOf({ author: 'me', text: 'DRAFT of an answer' })}</div>`;
    open('https://board.example/t/7', `<main><h1>Gates</h1><div>${thread}</div>${preview}<textarea></textarea></main>`);
    expect(postsIn().map(({ author }) => author)).toEqual(['ada', 'ben']);
    await startReader();
    open('https://board.example/t/8', `<main><h1>Gates</h1><div>${thread}</div>${preview}</main>`);
    expect(postsIn().map(({ author }) => author)).toEqual(['ada', 'ben', 'me']);
  });

  test('a picture that somebody has posted without words is no post', () => {
    open('https://pond.example/@ada/1002', `<head>${PUBLISHED}</head><div><a href="/@ada">Ada Quill</a> <img src="/gate.jpg"> <a href="/@ada/1002"><time>3 Nov</time></a></div><div class="comments">Nobody has said anything about this picture yet.</div><div>About us</div>`);
    expect(postsIn()).toEqual([]);
  });

  test('a closed box to sign in does not make an article a private page', () => {
    open('https://gates.example/stories/1', `<div style="display: none"><form><input type="password"></form></div><main><article><h1>The gate opens again</h1>${TEXT}</article></main>`);
    expect(postsIn()).toHaveLength(1);
  });

  test.each(['related-posts', 'recommended', 'most-read', 'sidebar', 'newsletter-signup', 'cookie-notice'])('a box called "%s" holds no posts', (name) => {
    openFixture('headlines');
    const before = postsIn();
    const links = [1, 2, 3].map((number) => `<li><h3><a href="/elsewhere/${number}">Something else that you may like, part ${number}</a></h3></li>`);
    expect(add('body', `<div class="${name}"><ul>${links.join('')}</ul></div>`)).toEqual([]);
    expect(postsIn()).toEqual(before);
  });

  test.each(['Sponsor Posts', 'Sponsored by a maker of gates', 'Our sponsors', 'Advertisement'])('a box below the heading "%s" holds no posts', (heading) => {
    openFixture('headlines');
    const before = postsIn();
    const links = [1, 2, 3].map((number) => `<div><cite>A maker of gates:</cite><h3><a href="/r/${number}">Something that you may like to buy, part ${number}</a></h3></div>`);
    expect(add('body', `<div><h2>${heading}</h2>${links.join('')}</div>`)).toEqual([]);
    expect(postsIn()).toEqual(before);
  });

  test('a plain list of links below a discussion', () => {
    const posts = openFixture('forum-topic');
    const links = [1, 2, 3].map((number) => `<li><a href="/t/other-gates/${number}">Something else that you may like, part ${number}</a></li>`);
    document.querySelector('#main-outlet').insertAdjacentHTML('beforeend', `<ul>${links.join('')}</ul>`);
    expect(shown(postsIn())).toEqual(posts);
  });

  test('a list of papers is no article, whatever the page calls itself', () => {
    const paper = (/** @type {number} */ number) => `<dt><a href="/abs/2611.0${number}">papers:2611.0${number}</a></dt><dd><div>On the hinges of gates, part ${number}</div><div class="authors"><a href="/search?author=quill">Ada Quill</a></div><p>${PARAGRAPH}</p></dd>`;
    const list = `<main><h1>Gates and fences</h1><dl>${[1, 2, 3, 4].map(paper).join('')}</dl></main>`;
    open('https://papers.example/list/gates/recent', list);
    expect(postsIn()).toEqual([]);
    open('https://papers.example/', `<head><meta property="og:type" content="article"></head><body>${list}</body>`);
    expect(postsIn()).toEqual([]);
  });

  test.each(['/account/privacy', '/en/settings', '/@ada', '/tags/bread'])('what stands at %s is no article, however long it is', (path) => {
    const text = `<main><h1>Bread in a cold kitchen</h1>${`<p>${PARAGRAPH}</p>`.repeat(20)}</main>`;
    open(`https://gates.example${path}`, text);
    expect(postsIn()).toEqual([]);
    open('https://gates.example/bread', text);
    expect(postsIn()).toHaveLength(1);
  });

  test('an ad between the stories is marked as one, wherever it says so', () => {
    const story = (/** @type {number} */ number, above = '', below = '') => `<li>${above}<h2><a href="/stories/${number}">The gate opens for the ${number}. time</a></h2>${below}</li>`;
    open('https://gates.example/', `<main><ul>${story(1)}${story(2, '<span>Sponsored</span>')}${story(3, '', '<a class="ad-label" href="/ads">Paid content</a>')}</ul></main>`);
    expect(postsIn().map(({ ad }) => ad)).toEqual([false, true, true]);
  });
});
