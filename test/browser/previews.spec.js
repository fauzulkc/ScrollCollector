import http from 'node:http';
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';

const FEED = 'https://www.linkedin.com/feed/';
const PICTURES = 'https://media.licdn.com/dms/image/';
const MEGABYTE = 1024 * 1024;

/** @type {Awaited<ReturnType<typeof startExtension>>} */
let extension;
/** @type {import('@playwright/test').Page} */
let panel;
/** @type {import('@playwright/test').Page} */
let feed;

test.beforeEach(async () => {
  extension = await startExtension();
  panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true });
  await extension.context.route('https://www.linkedin.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Feed</title>' }));
  feed = await extension.context.newPage();
  await feed.goto(FEED);
});
test.afterEach(async () => {
  await extension.context.unrouteAll({ behavior: 'ignoreErrors' });
  await extension.stop();
});

/** Sends posts the way the page reader does, one for each picture. @param {string[]} images */
const collect = (images) => panel.evaluate(async ({ address, posts }) => {
  const [tab] = await chrome.tabs.query({ url: address });
  await chrome.scripting.executeScript({ target: { tabId: Number(tab.id) }, func: (seen) => chrome.runtime.sendMessage({ type: 'POSTS', posts: seen }), args: [posts] });
}, { address: FEED, posts: images.map((image, i) => ({ key: `li:urn:li:activity:${image}`, url: '', author: 'Ada Kim', authorUrl: '', text: `Notes from day ${i + 1}`, ad: false, image })) });

/** The stored pictures, by the address the post had. */
const stored = () => panel.evaluate(async () => {
  const database = await new Promise((resolve) => { indexedDB.open('scrollcollector').onsuccess = (event) => resolve(/** @type {any} */ (event.target).result); });
  const all = (/** @type {string} */ name) => new Promise((resolve) => {
    /** @type {any[]} */
    const entries = [];
    database.transaction(name).objectStore(name).openCursor().onsuccess = (/** @type {any} */ { target: { result: cursor } }) => {
      if (!cursor) return resolve(entries);
      entries.push([cursor.key, cursor.value]);
      cursor.continue();
    };
  });
  const posts = new Map(await all('posts'));
  const pictures = await all('previews');
  database.close();
  return Promise.all(pictures.map(async ([row, blob]) => {
    const { width, height } = await createImageBitmap(blob);
    return { image: posts.get(row).key.slice('li:urn:li:activity:'.length), type: blob.type, size: blob.size, width, height };
  }));
});

/** A photo: soft colours, or nothing but noise, which cannot be compressed. @param {{ width: number, height: number, noise?: boolean, type?: string }} how */
async function photo(how) {
  const base64 = await feed.evaluate(({ width, height, noise = false, type = 'image/jpeg' }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const pixels = context.createImageData(width, height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const x = (i / 4) % width;
      const colour = noise ? [Math.random() * 255, Math.random() * 255, Math.random() * 255] : [(x / width) * 255, (i / pixels.data.length) * 255, 128 + 60 * Math.sin(x / 40)];
      pixels.data.set([...colour, 255], i);
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL(type, 0.95).split(',')[1];
  }, how);
  return Buffer.from(base64, 'base64');
}

test('a picture is fetched without cookie and referrer, made small, and only then stored', async () => {
  await extension.context.addCookies([{ name: 'session', value: 'secret', domain: '.licdn.com', path: '/', secure: true, sameSite: 'None' }]);
  const pictures = {
    [`${PICTURES}wide.jpg`]: { contentType: 'image/jpeg', body: await photo({ width: 1600, height: 900 }) },
    [`${PICTURES}noise.png`]: { contentType: 'image/png', body: await photo({ width: 700, height: 1400, noise: true, type: 'image/png' }) },
    [`${PICTURES}small.webp`]: { contentType: 'image/webp', body: await photo({ width: 120, height: 90, type: 'image/webp' }) }
  };
  /** @type {import('@playwright/test').Request[]} */
  const requests = [];
  await extension.context.route('https://media.licdn.com/**', (route) => {
    requests.push(route.request());
    return route.fulfill(pictures[route.request().url()]);
  });

  await collect(Object.keys(pictures));
  await expect.poll(async () => (await stored()).length).toBe(3);
  const [wide, noise, small] = await stored();
  expect(wide).toMatchObject({ image: `${PICTURES}wide.jpg`, type: 'image/webp', width: 480, height: 270 });
  expect(small).toMatchObject({ image: `${PICTURES}small.webp`, type: 'image/webp', width: 120, height: 90 });
  expect(noise.type).toBe('image/webp');
  expect([[240, 480], [160, 320]]).toContainEqual([noise.width, noise.height]);
  for (const { size } of [wide, noise, small]) expect(size).toBeLessThanOrEqual(32_768);
  console.log('stored', [wide, noise, small].map(({ width, height, size }) => `${width} x ${height}: ${size} bytes`).join(', '));

  expect(requests).toHaveLength(3);
  for (const request of requests) {
    expect(request.serviceWorker()).toBeTruthy();
    expect(Object.keys(request.headers()).filter((name) => ['cookie', 'referer', 'origin'].includes(name))).toEqual([]);
  }
  // The same request with cookies would have shown one: the check above is not blind.
  await extension.worker.evaluate((address) => fetch(address, { credentials: 'include' }), `${PICTURES}small.webp`);
  expect(requests[3].headers().cookie).toBe('session=secret');
  expect(extension.errors).toEqual([]);
});

test('what is no picture of the site stores nothing and does not hold up the next one', async () => {
  const picture = await photo({ width: 300, height: 200 });
  const elsewhere = http.createServer((_, response) => response.writeHead(200, { 'content-type': 'image/jpeg', 'access-control-allow-origin': '*' }).end(picture));
  await new Promise((resolve) => elsewhere.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (elsewhere.address());
  const large = Buffer.concat([picture, Buffer.alloc(20 * MEGABYTE)]);
  const answers = {
    [`${PICTURES}page`]: { contentType: 'text/html', body: '<!doctype html><title>Sign in</title>' },
    [`${PICTURES}drawing.svg`]: { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>' },
    [`${PICTURES}moved`]: { status: 302, headers: { location: `http://127.0.0.1:${port}/picture.jpg` } },
    [`${PICTURES}large.jpg`]: { contentType: 'image/jpeg', body: large },
    [`${PICTURES}says-it-is-small.jpg`]: { contentType: 'image/jpeg', headers: { 'content-type': 'image/jpeg', 'content-length': '900' }, body: large },
    [`${PICTURES}last.jpg`]: { contentType: 'image/jpeg', body: picture }
  };
  /** @type {string[]} */
  const asked = [];
  await extension.context.route('https://media.licdn.com/**', (route) => {
    asked.push(route.request().url());
    const answer = answers[route.request().url()];
    return answer && route.fulfill(answer); // nothing answers the others
  });

  try {
    const [page, drawing, moved, tooLarge, saysItIsSmall, last] = Object.keys(answers);
    await collect([FEED, page, drawing, moved]);
    await collect([tooLarge, saysItIsSmall, `${PICTURES}never-answers.jpg`, last]);
    await expect.poll(async () => (await stored()).map(({ image }) => image), { timeout: 30_000 }).toEqual([last]);
    expect(asked).toEqual([page, drawing, moved, tooLarge, saysItIsSmall, `${PICTURES}never-answers.jpg`, last]);
    expect(extension.errors).toEqual([]);
  } finally {
    elsewhere.close();
  }
});
