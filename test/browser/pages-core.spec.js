/**
 * The page reader in Chrome, with the built extension: when it sends a post, and what never leaves a page. The pages
 * are in fixtures/pages, with the posts a person finds on them; their words are invented.
 */
import { expect, test } from '@playwright/test';
import { EVERY_PAGE } from '../../lib/sites.js';
import { abridged, EVERYWHERE, GITHUB, HACKER_NEWS, MEDIUM } from '../fixtures/pages/expected.js';
import { startExtension } from './helpers/extension.js';
import { recordMessages, servePages, startCollecting, storedPosts } from './helpers/pages.js';

const FEED = 'https://feed.example/';
const ALL = [...EVERYWHERE, ...HACKER_NEWS, ...MEDIUM, ...GITHUB];
const FIXTURES = Object.fromEntries(ALL.map(({ file, address }) => [address, `pages/${file}`]));
/** The pages in parts that run side by side. Those of one site stay together, because a post can be on several of them. @type {(typeof ALL)[]} */
const PARTS = Array.from({ length: 6 }, () => []);
for (const pages of Object.values(Object.groupBy(ALL, ({ address }) => new URL(address).host)).sort((a, b) => b.length - a.length)) {
  PARTS.reduce((shortest, part) => (part.length < shortest.length ? part : shortest)).push(...pages);
}

/** @typedef {{ extension: Awaited<ReturnType<typeof startExtension>>, panel: import('@playwright/test').Page, recorded: Awaited<ReturnType<typeof recordMessages>>, open: (address: string) => Promise<import('@playwright/test').Page> }} Started */

/**
 * Starts the extension, serves pages under real addresses, and closes everything.
 * @param {Record<string, string>} pages
 * @param {(started: Started) => Promise<void>} use
 * @param {{ everySite?: boolean }} [settings]
 */
async function withPages(pages, use, { everySite = true } = {}) {
  const extension = await startExtension({ allow: [...EVERY_PAGE], viewport: { width: 1000, height: 800 } });
  try {
    await servePages(extension.context, pages);
    const panel = await startCollecting(extension);
    await extension.change(panel, { type: 'set', name: 'everySite', value: everySite });
    const recorded = await recordMessages(extension.worker);
    await use({
      extension,
      panel,
      recorded,
      async open(address) {
        const page = await extension.context.newPage();
        await page.goto(address);
        return page;
      }
    });
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** One post of a feed as sites nobody has described build it. @param {string} name @param {string} text */
const postOf = (name, text) => `<article class="post"><a class="author" href="/@ada">Ada Quill</a> <a href="/posts/${name}"><time>3 Nov</time></a><div class="text">${text}</div></article>`;

/** @param {string} posts @param {string} [script] */
const feedOf = (posts, script = '') => `<!doctype html><html lang="en"><head><title>A feed</title>
<style>body { margin: 0 } .post { height: 160px; margin-bottom: 20px } .is-short .rest { display: none }</style></head>
<body><main><p id="clock"></p><div class="feed">${posts}</div></main><script>${script}</script></body></html>`;

/** Scrolls to the end as a person does. @param {import('@playwright/test').Page} page */
async function readThrough(page) {
  for (let below = 1; below > 0;) {
    await page.waitForTimeout(120);
    below = await page.evaluate(() => {
      scrollBy(0, 400);
      return document.documentElement.scrollHeight - innerHeight - Math.ceil(scrollY);
    });
  }
}

PARTS.forEach((pages, part) => test(`every post of a page is sent once, with its author and its address, and nothing else; the page stays as it was (part ${part + 1})`, async () => {
  test.slow();
  await withPages(FIXTURES, async ({ open, recorded, panel }) => {
    for (const { file, address, posts } of pages) {
      const before = (await recorded.posts()).length;
      const sent = async () => (await recorded.posts()).slice(before).map(({ url, author, authorUrl, text }) => ({ url, author, authorUrl, text: abridged(text) }));
      const page = await open(address);
      const html = await page.content();
      await readThrough(page);
      await expect.poll(async () => (await sent()).length, { message: file }).toBeGreaterThanOrEqual(posts.length);
      await page.waitForTimeout(400);
      expect.soft(new Set(await sent()), file).toEqual(new Set(posts));
      expect.soft(await sent(), file).toHaveLength(posts.length);
      expect(await page.content(), file).toBe(html);
      await page.close();
    }
    // A post that was seen in a list and on its own page is one post, with the longer of the two texts.
    const longest = new Map();
    for (const { url, text } of pages.flatMap(({ posts }) => posts)) if (text.length > (longest.get(url)?.length ?? 0)) longest.set(url, text);
    expect(new Map((await storedPosts(panel)).map(({ url, text }) => [url, abridged(text)]))).toEqual(longest);
  });
}));

test('the words of a post are those on the screen', async () => {
  const words = {
    'Tea 3\nSoup 5': '<table><tr><td>Tea</td><td>3</td></tr><tr><td>Soup</td><td>5</td></tr></table>',
    '#soup and bread': '<p><span aria-hidden="true">#soup</span><span class="for-screen-readers">hashtag soup</span> and bread<span class="for-print">, page 1</span></p>',
    'Soup with rye bread': '<p>Soup with <a href="/bread" role="button">rye bread</a> <a href="#share" role="button">Share</a></p>',
    'Ask Ada, she knows.': '<p>Ask <span style="display: inline-flex"><b>Ada</b></span>, she knows.</p>',
    'Soup of the day\nHow?': '<p>Soup of the day</p><details><summary>How?</summary>UNSEEN words <p>UNSEEN words</p></details>',
    ...Object.fromEntries(['opacity: 0', 'color: transparent', '-webkit-text-fill-color: rgb(10 20 30 / 0)', 'color: transparent; text-shadow: 0 0 9px red', 'clip-path: inset(50%)', 'clip-path: circle(0)', 'max-height: 0; overflow: hidden', 'position: absolute; clip: rect(0 0 0 0)', 'position: fixed; top: -9999px']
      .map((style, i) => [`Soup number ${i}`, `<p>Soup number ${i}</p><p style="${style}">UNSEEN words</p>`])),
    'Soup in a component': '<p>Soup in a component</p><blind-box><p>UNSEEN words</p></blind-box>',
    'Colours that shine through': '<h3 style="color: transparent; background: linear-gradient(red, blue); -webkit-background-clip: text"><span>Colours</span></h3><p style="color: transparent; -webkit-text-stroke: 1px red">that shine</p><p style="color: transparent"><b style="color: red">through</b></p>'
  };
  const styles = '<style>.for-screen-readers { position: absolute; width: 1px; height: 1px; overflow: hidden } .for-print { display: none }</style>';
  const component = 'customElements.define("blind-box", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "A box"; } });';
  await withPages({ [FEED]: feedOf(styles + Object.values(words).map((html, i) => postOf(`letter-${i}`, html)).join(''), component) }, async ({ open, recorded }) => {
    await readThrough(await open(FEED));
    const texts = async () => (await recorded.posts()).map(({ text }) => text.replace(/\n+/g, '\n')).sort();
    await expect.poll(texts).toEqual(Object.keys(words).map((text) => text.replace('Colours that shine through', 'Colours\nthat shine\nthrough')).sort());
  });
});

test('a post that a page lets appear slowly is sent once it can be seen', async () => {
  const fade = '<style>.fades { opacity: 0; transition: opacity 0.6s } .is-there { opacity: 1 }</style>';
  const show = (/** @type {string} */ selector) => `function show() { for (const part of document.querySelectorAll('${selector}')) part.classList.add('is-there'); }`;
  const text = '<p>One writes an answer with care, and looks at it before anybody else does.</p>';
  const pages = {
    // As pages do until their letters have been loaded.
    'https://all.example/': feedOf(fade + postOf('one', 'A letter from the lighthouse') + postOf('two', 'A letter from the harbour'), `document.body.className = 'fades'; ${show('body')}`),
    'https://article.example/letter': `<!doctype html><html lang="en"><head><title>A letter</title>${fade}</head><body class="fades"><article><h1>A letter</h1>${text.repeat(3)}</article><script>${show('body')}</script></body></html>`,
    // As they do when somebody scrolls to a post, and with the words of one that is there already.
    'https://each.example/': feedOf(fade + (postOf('one', 'A letter from the lighthouse') + postOf('two', 'A letter from the harbour')).replaceAll('class="post"', 'class="post fades"'), show('.post')),
    'https://words.example/': feedOf(fade + (postOf('one', 'A letter from the lighthouse') + postOf('two', 'A letter from the harbour')).replaceAll('class="text"', 'class="text fades"'), show('.text')),
    // A site that is described, and a script that changes the style itself.
    'https://x.com/ada': `<!doctype html><html lang="en"><body><main>${['one', 'two'].map((name, i) => `<article data-testid="tweet" style="opacity: 0"><div data-testid="User-Name"><a href="/ada"><span>Ada Quill</span></a><a href="/ada">@ada</a><a href="/ada/status/${i + 1}"><time datetime="2026-11-03T09:14:00Z">3 Nov</time></a></div><div data-testid="tweetText">Letter ${name} from the lighthouse</div></article>`).join('')}</main>
      <script>function show() { let step = 0; const run = setInterval(() => { step += 1; for (const post of document.querySelectorAll('article')) post.style.opacity = step / 20; if (step === 20) clearInterval(run); }, 30); }</script></body></html>`
  };
  await withPages(pages, async ({ open, recorded }) => {
    await Promise.all(Object.keys(pages).map(async (address) => {
      const texts = async () => (await recorded.posts(new URL(address).host)).map((post) => post.text);
      const page = await open(address);
      await page.waitForTimeout(2500);
      expect.soft(await texts(), address).toEqual([]);
      await page.evaluate(() => /** @type {any} */ (window).show());
      await expect.poll(async () => (await texts()).length, { message: address, timeout: 15_000 }).toBe(address.includes('article') ? 1 : 2);
    }));
  });
});

test('the title of a picture that shows only while the mouse is over it is read then', async () => {
  const tile = (/** @type {string} */ name) => `<li><img src="/${name}.jpg" alt="" width="300" height="300"><h3><a href="/stories/${name}">The keeper of the ${name} and all who came after</a></h3></li>`;
  const pages = {
    'https://tiles.example/': `<!doctype html><html lang="en"><head><style>li { display: inline-block; position: relative } a { position: absolute; inset: 0; opacity: 0; transition: opacity 0.4s } li:hover a { opacity: 1 }</style></head>
      <body><main><ul>${['lighthouse', 'harbour', 'mill'].map(tile).join('')}</ul></main></body></html>`
  };
  await withPages(pages, async ({ open, recorded }) => {
    const page = await open('https://tiles.example/');
    await page.waitForTimeout(9000);
    expect(await recorded.posts()).toEqual([]);
    await page.locator('li').nth(1).hover();
    await expect.poll(async () => (await recorded.posts()).map(({ text }) => text)).toEqual(['The keeper of the harbour and all who came after']);
  });
});

/** Fields as sites and their editors build them. */
const FIELDS = '<div class="field" contenteditable="true" role="textbox" dir="auto"><p><br></p></div><div class="field" contenteditable="true"></div><textarea class="field"></textarea><input class="field">';

/** Writes into the field that has the focus. @param {import('@playwright/test').Page} page */
async function write(page) {
  await page.keyboard.type('DRAFT of an ');
  await page.keyboard.insertText('answer that nobody else may see, longer than most of the posts on this page are. ');
}

PARTS.forEach((pages, part) => test(`what somebody is typing is in no message of any page (part ${part + 1})`, async () => {
  test.slow();
  const empty = 'https://feed.example/pictures';
  await withPages({ ...FIXTURES, [empty]: feedOf(postOf('one', '') + postOf('two', '<img src="/two.jpg" width="300" height="100">') + postOf('three', 'Who has the key?')) }, async ({ open, recorded, panel }) => {
    for (const address of [empty, ...pages.map(({ address }) => address)]) {
      const page = await open(address);
      // Below the first words of the page, and at the end of what looks like a post.
      await page.evaluate((fields) => {
        for (const part of new Set([document.querySelector('h1, h2, h3, p, .titleline, time'), document.querySelector('article, main, tr.athing td:last-child, li')])) part?.insertAdjacentHTML('beforeend', fields);
      }, FIELDS);
      for (const field of await page.locator('.field:visible').all()) {
        await field.focus();
        await write(page);
      }
      await readThrough(page);
      await page.waitForTimeout(300);
      expect(await page.locator('.field:visible').first().evaluate((field) => field.value ?? field.textContent), address).toContain('DRAFT');
      await page.close();
    }
    expect((await recorded.posts()).map(({ text }) => text)).toContain('Who has the key?');
    expect(JSON.stringify(await recorded.messages())).not.toContain('DRAFT');
    expect(JSON.stringify(await storedPosts(panel))).not.toContain('DRAFT');
  });
}));

test('a comment below a post without words does not become this post, on Facebook and on LinkedIn', async () => {
  const facebook = `<div role="article" aria-posinset="1"><h4><a href="https://www.facebook.com/ola.berg.oven"><strong>Ola Berg</strong></a></h4>
<span><a href="https://www.facebook.com/ola.berg.oven/posts/pfbid02ola1">3 h</a></span><img src="https://scontent.fbcdn.net/oven.jpg" width="500" height="300">
<form><div class="field" contenteditable="true" role="textbox" dir="auto"><p dir="auto"><br></p></div></form></div>`;
  const linkedin = `<div class="feed-shared-update-v2" data-urn="urn:li:activity:7513000000000000901"><div class="update-components-actor"><a href="https://www.linkedin.com/in/ola-berg"><span class="update-components-actor__name"><span aria-hidden="true">Ola Berg</span></span></a></div>
<img src="https://media.licdn.com/oven.jpg" width="500" height="300"><div class="feed-shared-update-v2__comments-container"><div class="comments-comment-box"><div class="field ql-editor" contenteditable="true"><p><br></p></div></div></div></div>`;
  const pages = { 'https://www.facebook.com/': facebook, 'https://www.linkedin.com/feed/': linkedin };
  await withPages(Object.fromEntries(Object.entries(pages).map(([address, post]) => [address, `<!doctype html><html lang="en"><body><main><div role="feed">${post}</div></main></body></html>`])), async ({ open, recorded, panel }) => {
    for (const address of Object.keys(pages)) {
      const page = await open(address);
      await page.locator('.field').click();
      await write(page);
      await page.waitForTimeout(1000);
      expect(await page.locator('.field').textContent()).toContain('DRAFT');
    }
    expect(JSON.stringify(await recorded.messages())).not.toContain('DRAFT');
    expect(await storedPosts(panel)).toEqual([]);
  });
});

test('a draft that a page shows beside its field is in no message, wherever and whenever it shows it', async () => {
  const reply = (/** @type {string} */ name, /** @type {string} */ text, more = '') => `<div class="reply" id="${name}"><a href="/u/${name}">${name}</a> <a href="/t/flour#${name}">#${name.length}</a> <time>2 h</time><div class="body"><p>${text}</p></div>${more}</div>`;
  const box = (/** @type {string} */ name) => `<div><textarea class="field"></textarea><button>Bold</button><div class="place ${name}"></div></div>`;
  const first = reply('ada', 'Take a dark rye flour, and give the dough a night to rise.');
  const second = 'Wheat is fine, too, if you wait long enough for it.';
  const text = '<p>One writes an answer with care, and looks at it before anybody else does.</p>';
  /** Draws the draft a moment after each key, and again when the button is pressed. */
  const page = (/** @type {string} */ body, shape = '<p>DRAFT</p>', wait = 300) => `<!doctype html><html lang="en"><head><title>Flour</title></head><body><main>${body}</main><script>
    const [field, place] = [document.querySelector('.field'), document.querySelector('.place')];
    const draw = (words) => { place.innerHTML = ${JSON.stringify(shape)}.replace('DRAFT', words); };
    field.addEventListener('input', () => setTimeout(() => draw(field.value), ${wait}));
    document.querySelector('button').addEventListener('click', () => draw('<b>' + field.value + '</b>'));
  </script></body></html>`;
  const pages = {
    'https://flour.example/t/below': page(`<h1>Which flour?</h1>${first}${reply('ben', second)}${box('css-3fa')}`, reply('me', 'DRAFT')),
    'https://flour.example/t/within': page(`<h1>Which flour?</h1>${first}${reply('ben', second, box('css-3fa'))}`),
    'https://flour.example/article': page(`<article><h1>How to answer</h1>${text.repeat(3)}${box('css-3fa')}</article>`),
    'https://flour.example/t/late': page(`<h1>Which flour?</h1>${first}${reply('ben', second)}${box('wmd-preview')}`, reply('me', 'DRAFT'), 3000)
  };
  await withPages(pages, async ({ open, recorded, panel }) => {
    await Promise.all(Object.keys(pages).map(async (address) => {
      const opened = await open(address);
      await opened.waitForTimeout(500);
      await opened.locator('.field').fill('DRAFT of an answer that nobody else may see, longer than most of the posts here.');
      await opened.waitForTimeout(3500);
      await opened.locator('button').evaluate((button) => button.click());
      await opened.waitForTimeout(500);
      expect(await opened.locator('.place').textContent(), address).toContain('DRAFT');
    }));
    expect(JSON.stringify(await recorded.messages())).not.toContain('DRAFT');
    expect(new Set((await storedPosts(panel)).map(({ author }) => author))).toEqual(new Set(['ada', 'ben', '']));
  });
});

for (const [title, script] of [
  ['a feed that adds a post every 150 ms and keeps the last ten: all sixty are collected', ''],
  ['the same feed on a page whose clock changes every 200 ms', 'setInterval(() => { document.querySelector("#clock").firstChild.data = String(Date.now()); }, 200);']
]) {
  test(title, async () => {
    const feed = feedOf('', `document.querySelector('#clock').textContent = '0'; ${script}
      let count = 0;
      const box = document.querySelector('.feed');
      window.scrolling = new Promise((done) => {
        const adding = setInterval(() => {
          count += 1;
          box.insertAdjacentHTML('beforeend', ${JSON.stringify(postOf('NUMBER', 'Letter NUMBER from the lighthouse'))}.replaceAll('NUMBER', count));
          if (box.children.length > 10) box.firstElementChild.remove();
          scrollTo(0, document.documentElement.scrollHeight);
          if (count === 60) { clearInterval(adding); done(); }
        }, 150);
      });`);
    await withPages({ [FEED]: feed }, async ({ open, panel }) => {
      const page = await open(FEED);
      await page.evaluate(() => /** @type {any} */ (window).scrolling);
      expect(await page.locator('.post').count()).toBe(10);
      await expect.poll(async () => (await storedPosts(panel)).length).toBe(60);
      const posts = await storedPosts(panel);
      expect(new Set(posts.map(({ text }) => text))).toEqual(new Set(Array.from({ length: 60 }, (_, i) => `Letter ${i + 1} from the lighthouse`)));
      expect(posts.every(({ author, url }) => author === 'Ada Quill' && url.startsWith(`${FEED}posts/`))).toBe(true);
    });
  });
}

test('a post 9,000 pixels below the window is sent when somebody scrolls there', async () => {
  const feed = feedOf(`${postOf('one', 'A letter from the top')}<div style="height: 9000px"></div>${postOf('two', 'A letter from the bottom')}`);
  await withPages({ [FEED]: feed }, async ({ open, recorded }) => {
    const texts = async () => (await recorded.posts()).map(({ text }) => text);
    const page = await open(FEED);
    await expect.poll(texts).toEqual(['A letter from the top']);
    await page.waitForTimeout(2000);
    expect(await texts()).toEqual(['A letter from the top']);
    await page.locator('.post').last().scrollIntoViewIfNeeded();
    await expect.poll(texts).toEqual(['A letter from the top', 'A letter from the bottom']);
  });
});

test('a post that is opened with "more" is stored once, with its whole text', async () => {
  const rest = 'and behind it was a garden with nine pear trees.';
  const feed = feedOf(
    postOf('loaded', 'Nobody had opened the gate for years, <button>…more</button>') + postOf('uncovered', `<div class="is-short">Nobody had opened the door for years, <span class="rest">${rest}</span><button>…more</button></div>`),
    `addEventListener('click', ({ target }) => {
      if (target.closest('.is-short')) target.closest('.is-short').classList.remove('is-short');
      else if (target.matches('button')) target.replaceWith(${JSON.stringify(rest)});
    });`
  );
  await withPages({ [FEED]: feed }, async ({ open, panel }) => {
    const texts = async () => (await storedPosts(panel)).map(({ text }) => text).sort();
    const page = await open(FEED);
    await expect.poll(texts).toEqual(['Nobody had opened the door for years,', 'Nobody had opened the gate for years,']);
    await page.locator('button').last().click();
    await page.locator('button').first().click();
    await expect.poll(texts).toEqual([`Nobody had opened the door for years, ${rest}`, `Nobody had opened the gate for years, ${rest}`]);
  });
});

test('a new prompt collects a post that was refused before and is still on the page', async () => {
  const feed = feedOf(postOf('soup', 'Slow cooked bean soup with garlic, and which bread to eat with it') + postOf('chess', 'Notes on the endgame: rook and pawn against rook, with three positions to practise'));
  await withPages({ [FEED]: feed }, async ({ extension, open, recorded, panel }) => {
    const prompt = (/** @type {string} */ id, /** @type {string} */ text) => ({ type: 'add-prompt', prompt: { id, text } });
    await extension.change(panel, prompt('chess', 'chess games and endgame studies'));
    await open(FEED);
    await expect.poll(async () => (await storedPosts(panel)).map(({ key }) => key)).toEqual([`u:${FEED}posts/chess`]);
    await expect.poll(async () => (await recorded.posts()).length).toBe(2);
    await extension.change(panel, prompt('food', 'recipes and home cooking'));
    await expect.poll(async () => (await storedPosts(panel)).map(({ key }) => key)).toEqual([`u:${FEED}posts/chess`, `u:${FEED}posts/soup`]);
  });
});

test('after an update of the extension the open page goes on, and nothing is collected twice', async () => {
  const [{ file, address, posts }] = HACKER_NEWS;
  await withPages({ [address]: `pages/${file}` }, async ({ extension, open, panel }) => {
    const texts = async (/** @type {import('@playwright/test').Page} */ from) => (await storedPosts(from)).map(({ text }) => text).sort();
    const before = posts.map(({ text }) => text).sort();
    const page = await open(address);
    await expect.poll(() => texts(panel)).toEqual(before);
    // Chrome loads an extension from a folder again in developer mode only.
    const extensions = await extension.context.newPage();
    await extensions.goto('chrome://extensions');
    await extensions.evaluate(() => /** @type {any} */ (chrome).developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const restarted = extension.context.waitForEvent('serviceworker');
    await extension.worker.evaluate(() => chrome.runtime.reload());
    await restarted;
    await page.evaluate(() => document.querySelector('tr.athing')?.parentElement?.insertAdjacentHTML('beforeend', `<tr class="athing submission" id="60000009"><td class="title"><span class="titleline"><a href="https://gates.example/">Which gate is open now?</a></span></td></tr>
      <tr><td class="subtext"><span class="subline"><a href="user?id=gannet" class="hnuser">gannet</a></span></td></tr>`));
    const reopened = await extension.openPanel();
    await expect.poll(() => texts(reopened)).toEqual([...before, 'Which gate is open now?'].sort());
    await page.waitForTimeout(1000);
    expect(await texts(reopened)).toHaveLength(posts.length + 1);
  }, { everySite: false });
});

test('when the extension is switched off and on again, the open page goes on', async () => {
  const [{ file, address, posts }] = HACKER_NEWS;
  await withPages({ [address]: `pages/${file}` }, async ({ extension, open, panel }) => {
    const page = await open(address);
    await expect.poll(async () => (await storedPosts(panel)).length).toBe(posts.length);
    const extensions = await extension.context.newPage();
    await extensions.goto('chrome://extensions');
    const { host } = new URL(extension.root);
    for (const isOn of [false, true]) await extensions.evaluate(([id, value]) => chrome.management.setEnabled(String(id), Boolean(value)), [host, isOn]);
    // Time for the page to get its new reader, as when a person goes back to it.
    await page.bringToFront();
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.querySelector('tr.athing')?.parentElement?.insertAdjacentHTML('beforeend', `<tr class="athing submission" id="60000010"><td class="title"><span class="titleline"><a href="https://gates.example/">Which gate is open now?</a></span></td></tr>
      <tr><td class="subtext"><span class="subline"><a href="user?id=gannet" class="hnuser">gannet</a></span></td></tr>`));
    const reopened = await extension.openPanel();
    await expect.poll(async () => (await storedPosts(reopened)).length).toBe(posts.length + 1);
  }, { everySite: false });
});

test('two thousand elements that change all the time cost the page little', async () => {
  const seconds = 5;
  const cells = Array.from({ length: 2000 }, (_, i) => `<span class="cell">${i}</span> `).join('');
  const feed = feedOf(Array.from({ length: 20 }, (_, i) => postOf(`letter-${i}`, `Letter ${i} from the lighthouse`)).join(''), `
    document.querySelector('.feed').insertAdjacentHTML('beforeend', ${JSON.stringify(`<div>${cells}</div>`)});
    const all = document.querySelectorAll('.cell');
    let round = 0;
    setInterval(() => { round += 1; for (const cell of all) cell.textContent = round; }, 200);`);
  await withPages({ [FEED]: feed }, async ({ extension, open, panel }) => {
    const page = await open(FEED);
    const session = await extension.context.newCDPSession(page);
    await session.send('Performance.enable');
    /** Milliseconds of script in each second. */
    const measure = async () => {
      const spent = async () => (await session.send('Performance.getMetrics')).metrics.find(({ name }) => name === 'ScriptDuration')?.value ?? 0;
      const before = await spent();
      await page.waitForTimeout(seconds * 1000);
      return ((await spent()) - before) * 1000 / seconds;
    };
    await page.waitForTimeout(1000);
    const reading = await measure();
    await extension.change(panel, { type: 'set-site', host: 'feed.example', enabled: false });
    await page.waitForTimeout(300);
    const alone = await measure();
    console.log(`script in each second: ${reading.toFixed(1)} ms with the reader, ${alone.toFixed(1)} ms without`);
    expect(reading - alone).toBeLessThan(150);
  });
});
