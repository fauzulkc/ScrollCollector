/**
 * The pages of LinkedIn, X, Facebook, Instagram and YouTube in Chrome, with the built extension: what arrives in the
 * collection, and that nothing arrives of what a person is typing. Every field of every post is checked in
 * test/pages-social.test.js.
 */
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { recordMessages, servePages, startCollecting, storedPosts } from './helpers/pages.js';

/** Address, page, the field for a comment, one text with its lines, and who wrote the posts. Ads are not collected. */
const PAGES = [
  {
    address: 'https://www.linkedin.com/feed/', file: 'linkedin.html', field: '.ProseMirror',
    text: 'A radio from 1958 came in on Monday.\n\nIt needed one capacitor and a good clean. #repair 📻',
    authors: ['Ada Lindgren', 'Jane Kim', 'Ola Berg', 'Priya Raman', 'Tidal Power Lab']
  },
  {
    address: 'https://www.linkedin.com/feed/?classic', file: 'linkedin-classic.html', field: '.ql-editor',
    text: 'Dinner at a place with eleven seats and no menu.\n\nThe leeks were burned on purpose. #cooking',
    authors: ['Amélie Durand', 'Priya Raman']
  },
  {
    address: 'https://x.com/home', file: 'x.html', field: '[role="textbox"]',
    text: 'Day 40 on the roof: the first tomatoes are red 🍅\n\nSeed list: rooftop.example/seeds #gardening',
    authors: ['Ivy Castellan', 'Kite Weather', 'Milo Grant', 'Nadia Brandt', 'Sana Iqbal', 'Sana Iqbal', 'Theo Lindqvist', 'Theo Lindqvist']
  },
  {
    address: 'https://x.com/ninaokafor/status/2001000000000000101', file: 'x-post.html', field: '[role="textbox"]',
    text: 'We moved the library catalogue off the old server on Friday. Nobody noticed, which was the goal.\n\n“Nineteen years without a restart. Tonight it goes dark.” (Old Server Fans)',
    authors: ['Félix Moreau', 'Nina Okafor']
  },
  {
    address: 'https://twitter.com/home', file: 'x-classic.html', field: '[role="textbox"]',
    text: 'I will never plant mint in open ground again.\n\n“One root of mint, two summers later: nine square metres.” (Allotment Notes)',
    authors: ['Ben Saltash', 'Dana Whitfield', 'Hugo Laurent', 'Marisol Vega 🌻', 'Priya Kapoor']
  },
  {
    address: 'https://www.facebook.com/', file: 'facebook.html', field: 'form [role="textbox"]',
    text: 'Comments are open: which loaf should come back in January?\nFollowing last week\'s storm we will likely open late on Monday. Share this with your neighbours 🥖',
    authors: ['Harbour Street Bakery', 'Ingrid Solheim', 'Jonas Weber', 'Lena Ortiz', 'Ola Berg', 'Paul Nkemelu', 'Tomás Reyes']
  },
  {
    address: 'https://www.instagram.com/', file: 'instagram.html', field: 'textarea',
    text: 'A crust like this needs steam, not magic 🍞\n\nShare your own tricks below. Thanks @mill.north for the flour.\n#sourdough #baking',
    authors: ['anna.on.ice', 'lena.bakes', 'lena.bakes']
  },
  {
    address: 'https://www.youtube.com/watch?v=Kx3vQ2mTzA0', file: 'youtube-watch.html', field: '#contenteditable-root',
    text: 'Building a bread oven from river clay\n\nClay from the river, sand from the yard, and a week of rain.\nThe drawings are on our site: millnorth.example/oven',
    authors: ['@millnorth', '@patientbaker', 'Clay and Patience', 'Clay and Patience', 'Mill North']
  }
];

/** @typedef {{ extension: Awaited<ReturnType<typeof startExtension>>, panel: import('@playwright/test').Page, recorded: Awaited<ReturnType<typeof recordMessages>> }} Started */

/** Starts the extension, serves pages under real addresses, and closes everything. @param {Record<string, string>} pages @param {(started: Started) => Promise<void>} use */
async function withExtension(pages, use) {
  const extension = await startExtension({ viewport: { width: 1000, height: 800 } });
  try {
    await servePages(extension.context, pages);
    const panel = await startCollecting(extension);
    await use({ extension, panel, recorded: await recordMessages(extension.worker) });
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** Scrolls to the end as a person does. @param {import('@playwright/test').Page} page */
async function readThrough(page) {
  for (let below = 1; below > 0;) {
    await page.waitForTimeout(150);
    below = await page.evaluate(() => {
      scrollBy(0, 300);
      return document.documentElement.scrollHeight - innerHeight - Math.ceil(scrollY);
    });
  }
}

for (const { address, file, field, text, authors } of PAGES) {
  test(`${file}: its posts are collected, a comment that is being typed is not`, async () => {
    await withExtension({ [address]: `pages/${file}` }, async ({ extension, panel, recorded }) => {
      const page = await extension.context.newPage();
      await page.goto(address);
      await page.locator(field).first().click();
      await page.keyboard.type('KEYBOARD words that nobody should see');
      await readThrough(page);
      await expect.poll(async () => (await storedPosts(panel)).map((post) => post.author).sort()).toEqual(authors);
      expect((await storedPosts(panel)).map((post) => post.text)).toContain(text);
      expect(await page.locator(field).first().evaluate((element) => element.value ?? element.textContent)).toContain('KEYBOARD');
      expect(JSON.stringify(await recorded.messages())).not.toMatch(/KEYBOARD|DRAFT/);
    });
  });
}

test('LinkedIn: a post gets its own address from the values that only the page itself can see', async () => {
  await withExtension({ 'https://www.linkedin.com/feed/': 'pages/linkedin.html' }, async ({ extension, panel }) => {
    const page = await extension.context.newPage();
    await page.goto('https://www.linkedin.com/feed/');
    await readThrough(page);
    await expect.poll(async () => Object.fromEntries((await storedPosts(panel)).map(({ author, url }) => [author, url]))).toEqual({
      'Jane Kim': 'https://www.linkedin.com/feed/update/urn:li:activity:7513000000000000001',
      'Tidal Power Lab': 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7513000000000000002',
      'Priya Raman': 'https://www.linkedin.com/feed/update/urn:li:activity:7513000000000000003',
      'Ola Berg': 'https://www.linkedin.com/feed/update/urn:li:activity:7513000000000000004',
      'Ada Lindgren': ''
    });
  });
});

test('Facebook: a post that is opened from the home page stays one post', async () => {
  const pages = { 'https://www.facebook.com/': 'pages/facebook.html', 'https://www.facebook.com/harbourstreetbakery/posts/pfbid02HarbourLoaf1': 'pages/facebook-post.html' };
  await withExtension(pages, async ({ extension, panel, recorded }) => {
    const byBakery = (posts) => posts.filter(({ author }) => author === 'Harbour Street Bakery');
    for (const [i, address] of Object.keys(pages).entries()) {
      await (await extension.context.newPage()).goto(address);
      await expect.poll(async () => byBakery(await recorded.posts())).toHaveLength(i + 1);
    }
    await expect.poll(async () => (await storedPosts(panel)).map(({ author }) => author)).toContain('Hal Ito');
    expect(byBakery(await storedPosts(panel))).toHaveLength(1);
  });
});

test('YouTube shows one Short after the other in the same place: each gets its own title and channel', async () => {
  await withExtension({ 'https://www.youtube.com/shorts/Ab1Cd2Ef3Gh': 'pages/youtube-shorts.html' }, async ({ extension, panel }) => {
    const page = await extension.context.newPage();
    await page.goto('https://www.youtube.com/shorts/Ab1Cd2Ef3Gh');
    const shorts = async () => (await storedPosts(panel)).map(({ key, author, text }) => [key, author, text]);
    const first = ['yt:Ab1Cd2Ef3Gh', '@flourandfire', 'Dough in 40 seconds #bread'];
    await expect.poll(shorts).toEqual([first]);
    // The address changes first, then the number of comments, then the words.
    await page.evaluate(() => {
      history.pushState({}, '', '/shorts/Zz9Yy8Xx7Ww');
      document.querySelector('#actions').textContent = '7';
    });
    await page.waitForTimeout(600);
    expect(await shorts()).toEqual([first]);
    await page.evaluate(() => {
      document.querySelector('h1 span').textContent = 'Shaping a round loaf';
      document.querySelector('span > a').textContent = '@millnorth';
    });
    await expect.poll(shorts).toEqual([first, ['yt:Zz9Yy8Xx7Ww', '@millnorth', 'Shaping a round loaf']]);
  });
});

test('X: a post that its author has made shorter keeps the words it had', async () => {
  const words = 'We moved the library catalogue off the old server on Friday. Nobody noticed, which was the goal.';
  const page = fs.readFileSync(`${import.meta.dirname}/../fixtures/pages/x-post.html`, 'utf8');
  const pages = { 'https://x.com/ninaokafor/status/2001000000000000101': page, 'https://x.com/ninaokafor': page.replace(words, 'We moved the catalogue.') };
  await withExtension(pages, async ({ extension, panel, recorded }) => {
    const beginnings = (posts) => posts.filter(({ key }) => key === 'x:2001000000000000101').map(({ text }) => text.split('\n')[0]);
    await (await extension.context.newPage()).goto('https://x.com/ninaokafor/status/2001000000000000101');
    await expect.poll(async () => beginnings(await storedPosts(panel))).toEqual([words]);
    await (await extension.context.newPage()).goto('https://x.com/ninaokafor');
    await expect.poll(async () => beginnings(await recorded.posts())).toEqual([words, 'We moved the catalogue.']);
    await panel.waitForTimeout(500);
    expect(beginnings(await storedPosts(panel))).toEqual([words]);
  });
});
