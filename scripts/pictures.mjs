/**
 * Makes the pictures of the panel for README.md and for the store, in docs/images: `npm run build && npm run pictures`.
 *
 * People and posts are invented. What becomes of the posts is not: the model in the package reads them and compares them
 * with the prompts, as it does with any other post.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { MESSAGE } from '../lib/messages.js';
import { startExtension } from '../test/browser/helpers/extension.js';
import { ROOT } from './build.mjs';

const FOLDER = path.join(ROOT, 'docs/images');
/** The size the Chrome Web Store asks for. */
const STORE = { width: 1280, height: 800 };
/** A side panel of the usual width. */
const PANEL = { width: 400, height: 760 };
/** The time on the panel's clock. By the real one "2 h" would be "yesterday" in a picture made at night. */
const NOW = new Date('2026-12-21T17:00');

const PROMPTS = [
  { id: 'jobs', name: 'Design jobs', text: 'remote jobs for designers' },
  { id: 'models', name: 'Small models', text: 'language models that run on your own computer' },
  { id: 'bread', name: 'Bread', text: 'baking bread at home' }
];

/** Newest first: hours ago, site, author, text, and what is drawn as its picture. @type {[number, string, string, string, ('loaf'|'sea')?][]} */
const POSTS = [
  [0.1, 'linkedin.com', 'Orla Finch', 'Open role: product designer, four days a week, fully remote inside Europe. A portfolio with two projects you are proud of is enough, no cover letter needed. We answer everybody within a week, and the first talk is with the people you would work with.'],
  [0.4, 'news.ycombinator.com', 'tidewater', 'Show HN: A language model of 24 MB that runs in a browser tab without a server'],
  [0.7, 'youtube.com', 'Bram Oosterhout', 'Sourdough at home: one loaf from start to finish, with every mistake I made on the way', 'loaf'],
  [1.3, 'github.com', 'example-labs', 'pocket-encoder: small text embeddings for devices without a graphics card. Quantised weights, one WebAssembly file, no dependencies.'],
  [2.2, 'x.com', 'Nadia Moss', 'Bread update: 75% water was too brave for this flour. 68% gives me an open crumb and a loaf that keeps its shape.'],
  [3.5, 'linkedin.com', 'Mateus Prado', 'After three weeks of comparing quantised language models on old laptops I have a simple rule: measure the memory first, the speed second, and only then the scores.'],
  [5, 'medium.com', 'Lena Ortiz', 'We are a remote team of six and we are looking for a visual designer. Here is what the first month will look like.'],
  [7, 'facebook.com', 'Hal Ito', 'The ferry was late again, but the sunrise over the harbour made up for it.', 'sea'],
  [26, 'instagram.com', 'the.corner.oven', 'Rye bread for beginners: flour, water, salt and three days of patience. The recipe is in the first comment.', 'loaf'],
  [29, 'news.ycombinator.com', 'harbourlight', 'Running a small language model on a ten-year-old phone'],
  [33, 'youtube.com', 'Small Kitchen Science', 'Why does home-made bread go stale? The chemistry of the crumb in nine minutes'],
  [50, 'x.com', 'Priya Nair', 'Hiring again: a remote product designer who likes to write. Part-time is fine.']
];

const extension = await startExtension({ viewport: PANEL, scale: 2 });
try {
  await extension.context.clock.setFixedTime(NOW);
  const panel = await extension.openPanel();
  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...PROMPTS.map((prompt) => ({ type: 'add-prompt', prompt })));
  await collect(panel);
  await fs.mkdir(FOLDER, { recursive: true });

  const light = await shot(panel, 'light');
  await panel.getByRole('button', { name: /^Bread/ }).click();
  const dark = await shot(panel, 'dark');
  await panel.getByRole('button', { name: /^All/ }).click();
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  const prompts = await shot(panel, 'light');
  await panel.getByRole('tab', { name: 'Posts' }).click();

  await compose('panel.png', { width: 960, height: 840 }, 2, `<div class="side">${framed(light)}${framed(dark)}</div>`);
  await compose('store-1.png', STORE, 1, `<div class="feed">${[0, 7, 1, 2, 3, 4].map((i) => postOf(POSTS[i])).join('')}</div>${framed(light)}`);
  await compose('store-2.png', STORE, 1, `<div class="side">${framed(prompts)}${framed(dark)}</div>`);
  await panel.setViewportSize(STORE);
  await fs.writeFile(path.join(FOLDER, 'store-3.png'), await shot(panel, 'light', 'css'));
  if (extension.errors.length) throw new Error(extension.errors.join('\n'));
  console.log((await fs.readdir(FOLDER)).map((name) => `docs/images/${name}`).join('\n'));
} finally {
  await extension.stop();
}

/** Puts the posts into the collection as a file does that is restored, so that the model reads them; then their pictures. @param {import('@playwright/test').Page} panel */
async function collect(panel) {
  const posts = POSTS.map(([hours, site, author, text], i) => ({ key: `u:https://${site}/${i}`, site, url: `https://${site}/${i}`, author, authorUrl: `https://${site}/${encodeURIComponent(author)}`, text, at: NOW.getTime() - hours * 3_600_000, collected: true, favourite: i === 2 }));
  const answer = await panel.evaluate((message) => chrome.runtime.sendMessage(message), { type: MESSAGE.RESTORE_POSTS, posts });
  if (!answer.ok) throw new Error(answer.error);
  await panel.getByRole('button', { name: /^Bread [1-9]/ }).waitFor();
  await panel.evaluate(drawPictures, Object.fromEntries(POSTS.map(([, , , text, picture]) => [text, picture])));
  await panel.reload();
  await panel.getByRole('button', { name: /^Bread [1-9]/ }).waitFor();
}

/** Runs in the panel. @param {Record<string, string|undefined>} pictures   by the text of the post */
async function drawPictures(pictures) {
  const answerOf = (/** @type {IDBRequest} */ request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const database = /** @type {IDBDatabase} */ (await answerOf(indexedDB.open('scrollcollector')));
  for (const { row, text } of await answerOf(database.transaction('posts').objectStore('posts').getAll())) {
    if (!pictures[text]) continue;
    const canvas = new OffscreenCanvas(480, 360);
    const pen = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const sky = pen.createLinearGradient(0, 0, 0, 360);
    const [top, bottom] = pictures[text] === 'sea' ? ['#2f4b7c', '#ffb37a'] : ['#e9d8c3', '#c9a67f'];
    sky.addColorStop(0, top);
    sky.addColorStop(1, bottom);
    pen.fillStyle = sky;
    pen.fillRect(0, 0, 480, 360);
    const ellipse = (/** @type {string} */ colour, /** @type {number[]} */ [x, y, width, height, turn = 0]) => {
      pen.fillStyle = colour;
      pen.beginPath();
      pen.ellipse(x, y, width, height, turn, 0, 7);
      pen.fill();
    };
    if (pictures[text] === 'sea') {
      ellipse('#ffe2b0', [250, 225, 52, 52]);
      pen.fillStyle = '#24476b';
      pen.fillRect(0, 230, 480, 130);
      for (let i = 0; i < 7; i++) ellipse('#ffcf9a', [250, 246 + i * 17, 58 - i * 6, 3]);
    } else {
      ellipse('#8a5a2b', [240, 205, 165, 95]);
      ellipse('#b97a3c', [240, 190, 158, 86]);
      for (let i = -1; i < 2; i++) ellipse('#efd3a4', [240 + i * 85, 175, 13, 52, 0.5]);
    }
    const picture = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    await answerOf(database.transaction('previews', 'readwrite').objectStore('previews').put(picture, row));
  }
  database.close();
}

/** @param {import('@playwright/test').Page} panel @param {'light'|'dark'} theme @param {'css'|'device'} [scale] @returns {Promise<Buffer>} */
async function shot(panel, theme, scale = 'device') {
  await extension.change(panel, { type: 'set', name: 'theme', value: theme });
  await panel.mouse.move(0, 0);
  await panel.evaluate(() => /** @type {HTMLElement|null} */ (document.activeElement)?.blur());
  await panel.waitForTimeout(400); // the pictures appear a moment after their cards
  return panel.screenshot({ scale });
}

/** @param {Buffer} picture */
function framed(picture) {
  return `<img class="panel" width="${PANEL.width}" src="data:image/png;base64,${picture.toString('base64')}">`;
}

/** A post on the invented page beside the panel: that of the late ferry matches nothing, so it is not in the panel. @param {typeof POSTS[number]} post */
function postOf([, , author, text]) {
  return `<article><b>${author}</b><p>${text}</p></article>`;
}

/** @param {string} name @param {{ width: number, height: number }} size @param {1|2} scale @param {string} content */
async function compose(name, size, scale, content) {
  const page = await extension.context.newPage();
  await page.setViewportSize(size);
  await page.setContent(`<!doctype html><style>
    body { margin: 0; height: 100vh; display: flex; align-items: center; justify-content: center; gap: 40px; font: 15px/1.5 system-ui, sans-serif; color: #1c1c24; background: #e9e8f6 }
    .side { display: flex; gap: 40px }
    .panel { border-radius: 12px; box-shadow: 0 10px 36px #2b2a5033 }
    .feed { width: 640px; height: 760px; overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 10px 36px #2b2a5033; padding: 8px 36px; box-sizing: border-box }
    article { padding: 18px 0; border-bottom: 1px solid #e6e6ee } article p { margin: 8px 0 0; font-size: 17px }
  </style>${content}`);
  await page.screenshot({ path: path.join(FOLDER, name), scale: scale === 2 ? 'device' : 'css' });
  await page.close();
}
