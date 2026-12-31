/**
 * Pages that change, come back or are left while the extension watches them, in Chrome with the built extension. What
 * the units of pages-watching.test.js say about a stand-in for the window is checked here with a real one.
 */
import { expect, test } from '@playwright/test';
import { feedOf, postOf, withPages } from './helpers/feed.js';
import { storedPosts } from './helpers/pages.js';

const FEED = 'https://feed.example/';
const OTHER = 'https://other.example/';
const LETTER = 'The keeper of the lighthouse wrote a long letter about the winter, the storms and the ships that did not come home. '.repeat(3).trim();
const BREAD = 'How to bake sourdough bread at home: flour, water, salt and a lot of patience, step by step for beginners, with a list of what can go wrong.';

/** @param {string} title @param {string} name @param {string} words */
const articleOf = (title, name, words) => `<h1>${title}</h1><p class="byline">By <a rel="author" href="/people/${name}">${name}</a></p><div class="words"><p>${words}</p></div>`;

/** @param {string} title @param {string} body @param {string} [script] */
const pageOf = (title, body, script = '') => `<!doctype html><html lang="en"><head><title>${title} - News</title><meta property="og:type" content="article"><meta property="og:title" content="${title}"></head>
<body style="margin: 0"><main>${body}</main><script>${script}</script></body></html>`;

/** The address, the author and the words of posts. @param {{ url: string, author: string, text: string }[]} posts */
const shown = (posts) => posts.map(({ url, author, text }) => `${new URL(url).pathname} ${author}: ${text.replace(/\n+/g, ' / ')}`);

test.describe('with the Back button', () => {
  const feed = feedOf(postOf('soup', 'Slow cooked bean soup with garlic, and which bread to eat with it') + postOf('chess', 'Notes on the endgame: rook and pawn against rook, with three positions to practise'));
  const pages = { [FEED]: feed, [OTHER]: '<!doctype html><title>Another page</title><p>Nothing here</p>' };
  const prompt = (/** @type {string} */ id, /** @type {string} */ text) => ({ type: 'add-prompt', prompt: { id, text } });

  for (const [title, before, meanwhile, collected] of /** @type {const} */ ([
    ['collecting was started meanwhile', { type: 'set', name: 'hasStarted', value: false }, { type: 'set', name: 'hasStarted', value: true }, ['chess', 'soup']],
    ['a pause has ended meanwhile', { type: 'set', name: 'paused', value: true }, { type: 'set', name: 'paused', value: false }, ['chess', 'soup']],
    ['a prompt was added meanwhile', prompt('chess', 'chess games and endgame studies'), prompt('food', 'recipes and home cooking'), ['chess', 'soup']]
  ])) {
    test(`a page comes back as it was left, and ${title}`, async () => {
      await withPages(pages, async ({ extension, open, panel }) => {
        const names = async () => (await storedPosts(panel)).filter((post) => post.collected).map(({ url }) => url.split('/').at(-1)).sort();
        await extension.change(panel, before);
        const page = await open(FEED);
        await page.evaluate(() => addEventListener('pageshow', ({ persisted }) => { /** @type {any} */ (globalThis).cameBack = persisted; }));
        await page.waitForTimeout(1000);
        expect(await names()).toEqual(before.type === 'add-prompt' ? ['chess'] : []);
        await page.goto(OTHER);
        await extension.change(panel, meanwhile);
        await page.goBack({ waitUntil: 'commit' });
        expect(await page.evaluate(() => /** @type {any} */ (globalThis).cameBack)).toBe(true);
        await expect.poll(names).toEqual([...collected]);
      }, { keepsPages: true });
    });
  }
});

for (const [title, off, on] of /** @type {const} */ ([
  ['everywhere', { type: 'set', name: 'paused', value: true }, { type: 'set', name: 'paused', value: false }],
  ['on one site', { type: 'set-site', host: 'feed.example', enabled: false }, { type: 'set-site', host: 'feed.example', enabled: true }]
])) {
  test(`a prompt that was added while reading was off ${title} finds what is on the open page`, async () => {
    const feed = feedOf(postOf('soup', 'Slow cooked bean soup with garlic, and which bread to eat with it') + postOf('chess', 'Notes on the endgame: rook and pawn against rook, with three positions to practise'));
    await withPages({ [FEED]: feed }, async ({ extension, open, recorded, panel }) => {
      const names = async () => (await storedPosts(panel)).filter((post) => post.collected).map(({ url }) => url.split('/').at(-1)).sort();
      await extension.change(panel, { type: 'set-site', host: 'feed.example', enabled: true }, { type: 'add-prompt', prompt: { id: 'chess', text: 'chess games and endgame studies' } });
      await open(FEED);
      await expect.poll(async () => (await recorded.posts()).length).toBe(2);
      await extension.change(panel, off, { type: 'add-prompt', prompt: { id: 'food', text: 'recipes and home cooking' } });
      await panel.waitForTimeout(500);
      expect(await names()).toEqual(['chess']);
      await extension.change(panel, on);
      await expect.poll(names).toEqual(['chess', 'soup']);
    });
  });
}

test('the words of one post are never sent under the address of another, whichever of the two changes first', async () => {
  const site = 'https://blog.example';
  /** Shows the next article as sites do that do not load a page: one thing after the other. */
  const next = `
    const steps = {
      address: () => history.pushState({}, '', '/bread'),
      title: () => { document.title = 'How to bake bread - News'; document.querySelector('h1').textContent = 'How to bake bread'; document.querySelector('.byline a').textContent = 'ben'; },
      words: () => { document.querySelector('.words').innerHTML = '<p>${BREAD}</p>'; },
      all: () => { document.querySelector('main').innerHTML = ${JSON.stringify(`<article>${articleOf('How to bake bread', 'ben', BREAD)}</article>`)}; document.title = 'How to bake bread - News'; }
    };
    function show(...order) { for (const [name, milliseconds] of order) setTimeout(steps[name], milliseconds); }`;
  const letter = pageOf('A letter from the lighthouse', `<article>${articleOf('A letter from the lighthouse', 'ada', LETTER)}</article>`, next);
  const card = `
    function show(...order) {
      const card = document.querySelector('.post');
      const steps = { words: () => { card.querySelector('.text').textContent = ${JSON.stringify(BREAD)}; }, address: () => { card.querySelectorAll('a')[1].href = '/bread'; } };
      for (const [name, milliseconds] of order) setTimeout(steps[name], milliseconds);
    }`;
  const cards = feedOf(postOf('one', LETTER) + postOf('two', 'The second letter from the lighthouse in winter'), card);
  const article = [`/letter ada: A letter from the lighthouse / ${LETTER}`, `/bread ben: How to bake bread / ${BREAD}`];
  const used = [`/posts/one Ada Quill: ${LETTER}`, '/posts/two Ada Quill: The second letter from the lighthouse in winter', `/bread Ada Quill: ${BREAD}`];
  /** @type {[string, string, [string, number][], string[]][]} */
  const cases = [
    ['an article, its title first', letter, [['address', 0], ['title', 0], ['words', 150]], article],
    ['an article, its address 300 ms before everything else', letter, [['address', 0], ['title', 300], ['words', 300]], article],
    ['an article, its address last', letter, [['all', 0], ['address', 400]], article],
    ['a card that is used again, its words first', cards, [['words', 0], ['address', 200]], used],
    ['a card that is used again, its address first', cards, [['address', 0], ['words', 200]], used]
  ];
  const addressOf = (/** @type {number} */ i) => `${site.replace('blog', `blog${i}`)}/letter`;
  await withPages(Object.fromEntries(cases.map(([, html], i) => [addressOf(i), html])), async ({ open, recorded, panel }) => {
    await Promise.all(cases.map(async ([, , order], i) => {
      const page = await open(addressOf(i));
      await page.waitForTimeout(1500);
      await page.evaluate((steps) => /** @type {any} */ (globalThis).show(...steps), order);
      await page.waitForTimeout(2500);
    }));
    const stored = await storedPosts(panel);
    for (const [i, [name, , , expected]] of cases.entries()) {
      const { host } = new URL(addressOf(i));
      expect.soft(shown(await recorded.posts(host)), `${name}: sent`).toEqual(expected);
      expect.soft(shown(stored.filter(({ url }) => new URL(url).host === host)), `${name}: stored`).toEqual(expected);
    }
  });
});

test('the next article below the first one is read, when the page has its address, and the first one is not sent again', async () => {
  const [letter, bread] = [['A letter from the lighthouse', 'ada', LETTER], ['How to bake bread', 'ben', BREAD]].map(([title, name, words]) => `<article data-address="/${name}" data-title="${title}">${articleOf(title, name, words)}<div style="height: 1500px"></div></article>`);
  const follow = (/** @type {string} */ add, /** @type {string} */ rename) => `
    let isAdded = false;
    addEventListener('scroll', () => {
      if (!isAdded && scrollY > 500) { isAdded = true; ${add} }
      const now = Array.from(document.querySelectorAll('article')).findLast((one) => one.getBoundingClientRect().top < 300);
      if (location.pathname === now.dataset.address) return;
      history.replaceState({}, '', now.dataset.address);
      ${rename}
    });`;
  const pages = {
    'https://news.example/ada': pageOf('A letter from the lighthouse', letter, follow(`document.querySelector('main').insertAdjacentHTML('beforeend', ${JSON.stringify(bread)});`, "document.title = now.dataset.title + ' - News';")),
    // Only what the page tells other sites changes with the address: nothing in it moves.
    'https://paper.example/ada': pageOf('A letter from the lighthouse', letter + bread, follow('', "document.querySelector('meta[property=\"og:title\"]').content = now.dataset.title;")).replace(/<title>.*<\/title>/, '<title>The Paper</title>')
  };
  await withPages(pages, async ({ open, recorded }) => {
    await Promise.all(Object.keys(pages).map(async (address) => {
      const page = await open(address);
      const sent = async () => shown(await recorded.posts(new URL(address).host));
      await expect.poll(sent, address).toEqual([`/ada ada: A letter from the lighthouse / ${LETTER}`]);
      await page.mouse.move(400, 400);
      for (const distance of [250, -250]) {
        for (let step = 0; step < 10; step++) {
          await page.mouse.wheel(0, distance);
          await page.waitForTimeout(100);
        }
        await page.waitForTimeout(1500);
      }
      expect(await sent(), address).toEqual([`/ada ada: A letter from the lighthouse / ${LETTER}`, `/ben ben: How to bake bread / ${BREAD}`]);
    }));
  });
});

test('posts count as seen in a window that is narrower than they are, and when only their parts have a place', async () => {
  const letters = [0, 1, 2].map((i) => `Letter number ${i} from the lighthouse in winter`);
  const pages = {
    'https://wide.example/': feedOf(`<style>.feed { width: 1300px }</style>${letters.map((text, i) => postOf(`${i}`, text)).join('')}`),
    'https://parts.example/': feedOf(letters.map((text, i) => `<article class="post" style="display: contents"><style>.part${i} { color: inherit }</style><div class="part${i}" style="height: 160px"><a class="author" href="/@ada">Ada Quill</a> <a href="/posts/${i}"><time>3 Nov</time></a><div class="text">${text}</div></div></article>`).join(''))
  };
  await withPages(pages, async ({ open, recorded }) => {
    for (const address of Object.keys(pages)) {
      await open(address);
      await expect.poll(async () => (await recorded.posts(new URL(address).host)).map(({ text }) => text), address).toEqual(letters);
    }
  }, { viewport: { width: 600, height: 700 } });
});

test('what a click uncovers at the end of an animation is read', async () => {
  const rest = ', about the storms, the ships that did not come home and the bread the keeper baked';
  const feed = feedOf(postOf('one', `<div class="is-short">Letter from the lighthouse in winter<span class="rest">${rest}</span> <button>See more</button></div>`) + postOf('two', 'A letter from the harbour'),
    'document.querySelector("button").onclick = () => setTimeout(() => document.querySelector(".is-short").classList.remove("is-short"), 400);');
  await withPages({ [FEED]: feed }, async ({ open, panel }) => {
    const texts = async () => (await storedPosts(panel)).map(({ text }) => text);
    const page = await open(FEED);
    await expect.poll(texts).toEqual(['Letter from the lighthouse in winter', 'A letter from the harbour']);
    await page.locator('button').click();
    await expect.poll(texts).toEqual([`Letter from the lighthouse in winter${rest}`, 'A letter from the harbour']);
  });
});

test('a long article in which something changes all the time leaves the page its time', async () => {
  const words = Array.from({ length: 300 }, (_, i) => `<p>The keeper has written <a href="/letters/${i}">letter number ${i}</a> from the lighthouse, <b>about the winter</b> and the storms of that year.</p>`).join('');
  const article = `<article>${articleOf('All of the letters', 'ada', 'So many people have read this: <b id="clock">0</b>')}${words}</article>`;
  const count = 'setInterval(() => { const clock = document.querySelector("#clock"); clock.textContent = Number(clock.textContent) + 1; }, 100);';
  await withPages({ 'https://news.example/letters': pageOf('All of the letters', article, count) }, async ({ extension, open, recorded }) => {
    const page = await open('https://news.example/letters');
    await expect.poll(async () => (await recorded.posts()).length, { timeout: 20_000 }).toBe(1);
    const session = await extension.context.newCDPSession(page);
    // The time of the processor, which does not depend on what else the computer does.
    await session.send('Performance.setTimeDomain', { timeDomain: 'threadTicks' });
    await session.send('Performance.enable');
    const spent = async () => (await session.send('Performance.getMetrics')).metrics.find(({ name }) => name === 'ScriptDuration')?.value ?? 0;
    const [before, start] = [await spent(), Date.now()];
    await page.waitForTimeout(10_000);
    const share = ((await spent()) - before) / ((Date.now() - start) / 1000);
    console.log(`scripts take ${(share * 100).toFixed(1)} % of the time while a long article keeps changing`);
    // Reading it again takes 3 percent (content/pace.js). Whoever reads after each change needs more than half of the time.
    expect(share).toBeLessThan(0.12);
  });
});
