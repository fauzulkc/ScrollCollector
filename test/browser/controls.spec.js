/** The frame of the panel and the controls every page is made of, in the real browser: sizes, colours, keyboard, focus. */
import { expect, test } from '@playwright/test';
import { MAXIMUM_PROMPTS } from '../../lib/settings/settings.js';
import { promptColour, siteColour } from '../../panel/format.js';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';

/** @typedef {Awaited<ReturnType<typeof startExtension>>} Extension */

const STARTED = { type: 'set', name: 'hasStarted', value: true };
const LONG_WORD = 'Unbreakable'.repeat(6).slice(0, 60);
const LONG_HOST = `${'a-long-name.'.repeat(4)}example-host.org`;
const TWENTY = Array.from({ length: 20 }, (_, i) => `subject number ${i} of twenty`);

/** @type {Extension} */
let extension;
/** @type {import('@playwright/test').Page} */
let panel;

/** @param {object[]} changes @param {import('./helpers/seed.js').SeedPost[]} posts @param {{ width: number, height: number }} [size] */
async function open(changes, posts, size = { width: 420, height: 800 }) {
  extension = await startExtension({ viewport: size });
  panel = await extension.openPanel();
  await extension.change(panel, STARTED, ...changes);
  await seed(panel, posts);
  await panel.locator('.card').first().waitFor();
}

/** Everything that was going to be drawn has been drawn. */
const settled = () => panel.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))); }));

/**
 * What does not fit: sideways scrolling, text or controls that leave their card or the panel, controls on top of each
 * other. @param {string} [place] looked at, if not the page
 */
const misfits = (place = '.page:not([hidden])') => panel.evaluate((selector) => {
  const found = [];
  const page = document.querySelector(selector);
  for (const element of [document.documentElement, document.body, page, ...page.querySelectorAll('.posts')]) if (element.scrollWidth > element.clientWidth) found.push(`scrolls sideways: ${element.className || element.tagName}`);
  /** The part of a box that nothing cuts off. */
  const visible = (element, box) => {
    let { left, top, right, bottom } = box;
    for (let parent = element; parent !== page; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowX === 'visible') continue;
      const cut = parent.getBoundingClientRect();
      [left, top, right, bottom] = [Math.max(left, cut.left), Math.max(top, cut.top), Math.min(right, cut.right), Math.min(bottom, cut.bottom)];
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const frameOf = (element) => element.closest('.card, .notice, .dialog, .menu')?.getBoundingClientRect() ?? { left: 0, right: innerWidth, top: -Infinity, bottom: Infinity };
  const leaves = (box, frame) => box.width > 1 && box.height > 1 && (box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom);
  /** Whether a text ends with an ellipsis, or can be scrolled to its end. */
  const showsThatItGoesOn = (element) => {
    for (let parent = element; parent !== page; parent = parent.parentElement) {
      const { textOverflow, overflowX } = getComputedStyle(parent);
      if (textOverflow === 'ellipsis' || overflowX === 'auto') return true;
    }
    return false;
  };
  const texts = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const element = texts.currentNode.parentElement;
    if (element.closest('.visually-hidden')) continue;
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    for (const box of range.getClientRects()) {
      const seen = visible(element, box);
      if (leaves(seen, frameOf(element))) found.push(`text leaves its place: ${texts.currentNode.data.slice(0, 40)}`);
      if (seen.height > 1 && seen.width < box.width - 1 && !showsThatItGoesOn(element)) found.push(`text is cut off: ${texts.currentNode.data.slice(0, 40)}`);
    }
  }
  const nameOf = (element) => element.getAttribute('aria-label') ?? element.textContent;
  for (const place of page.querySelectorAll('.card, .filter-line')) {
    const controls = [...place.querySelectorAll('button, a')].map((element) => ({ element, box: element.getBoundingClientRect() }));
    for (const { element, box } of controls) {
      if (leaves(box, frameOf(element))) found.push(`control leaves its place: ${nameOf(element)}`);
      for (const other of controls) {
        const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
        const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
        if (other.element !== element && across > 1 && down > 1) found.push(`controls cover each other: ${nameOf(element)} and ${nameOf(other.element)}`);
      }
    }
  }
  return [...new Set(found)];
}, place);

/** Texts whose contrast is under 4.5:1 and pictures under 3:1, with everything that is drawn at the moment. */
const faint = () => panel.evaluate(() => {
  const brush = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const rgba = (colour) => {
    if (!known.has(colour)) {
      brush.clearRect(0, 0, 1, 1);
      brush.fillStyle = colour;
      brush.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = brush.getImageData(0, 0, 1, 1).data;
      known.set(colour, [red, green, blue, alpha / 255]);
    }
    return known.get(colour);
  };
  const over = ([red, green, blue, alpha], ground) => [red, green, blue].map((value, i) => value * alpha + ground[i] * (1 - alpha));
  const groundOf = (element) => {
    if (!element) return [255, 255, 255];
    const colour = rgba(getComputedStyle(element).backgroundColor);
    return colour[3] === 1 ? colour.slice(0, 3) : over(colour, groundOf(element.parentElement));
  };
  const light = (colour) => {
    const [red, green, blue] = colour.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (one, other) => (Math.max(light(one), light(other)) + 0.05) / (Math.min(light(one), light(other)) + 0.05);
  const isShown = (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && element.getClientRects().length > 0;
  const found = [];
  let seen = 0;
  const check = (element, colour, least, what) => {
    seen++;
    const ground = groundOf(element);
    const value = contrast(over(rgba(colour), ground), ground);
    if (value < least) found.push(`${value.toFixed(2)} ${what} (${element.className || element.tagName})`);
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const element = texts.currentNode.parentElement;
    if (texts.currentNode.data.trim() && isShown(element) && !element.closest('.visually-hidden')) check(element, getComputedStyle(element).color, 4.5, texts.currentNode.data.slice(0, 40));
  }
  for (const icon of document.querySelectorAll('svg.icon')) if (isShown(icon)) check(icon.parentElement, getComputedStyle(icon).color, 3, 'icon');
  for (const field of document.querySelectorAll('input[placeholder]')) if (isShown(field)) check(field, getComputedStyle(field, '::placeholder').color, 4.5, field.placeholder);
  return { found: [...new Set(found)], seen };
});

test.describe('awkward posts and twenty prompts', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    const changes = TWENTY.map((text, i) => ({ type: 'add-prompt', prompt: { id: `p${i}`, name: i % 3 ? `Subject ${i}` : `A much longer name for subject number ${i}`, text, collects: i % 4 !== 3 } }));
    const posts = manyPosts(60).map((post, i) => ({
      ...post,
      ad: i % 4 === 0,
      like: { prompt: TWENTY[i % 20], cosine: 0.6 + (i % 9) / 40 },
      ...(i % 3 === 0 ? { text: `${LONG_WORD} ${post.text}` } : {}),
      ...(i % 5 === 0 ? { site: LONG_HOST, url: `https://${LONG_HOST}/${i}`, author: `A person with a very long name ${LONG_WORD}` } : {}),
      ...(i % 7 === 0 ? { text: 'سطر طويل من اليمين إلى اليسار عن الميناء والعبارات. '.repeat(6), author: 'سارة' } : {}),
      ...(i % 11 === 0 ? { author: '', url: '' } : {})
    }));
    await open(changes, posts, { width: 360, height: 600 });
  });
  test.afterAll(async () => extension.stop());

  test('leave room for a whole card in a small panel', async () => {
    const { bottom } = await panel.locator('.card').first().evaluate((card) => card.getBoundingClientRect());
    expect(bottom).toBeLessThanOrEqual(600);
  });

  for (const theme of ['light', 'dark']) {
    test(`fit into every width, and can be read, with ${theme} colours`, async () => {
      await extension.change(panel, { type: 'set', name: 'theme', value: theme });
      for (const width of [210, 320, 360, 420, 560, 900, 1400]) {
        await panel.setViewportSize({ width, height: 900 });
        for (const [chosen, place] of [['Subject 1 ', 0], ['All', 0], ['All', 1500], ['All', 1e9]]) {
          await panel.getByRole('toolbar', { name: 'Prompts' }).getByRole('button', { name: chosen }).first().click();
          await panel.evaluate((top) => { document.querySelector('.posts').scrollTop = top; }, place);
          await settled();
          expect(await misfits(), `${width} px, ${chosen}, ${place}`).toEqual([]);
          if (width !== 360 && width !== 900) continue; // colours do not depend on the width
          const { found, seen } = await faint();
          expect(found, `${width} px, ${chosen}, ${place}`).toEqual([]);
          expect(seen).toBeGreaterThan(40);
        }
      }
      expect(extension.errors).toEqual([]);
    });
  }
});

test('a word of sixty letters is broken, not cut off, wherever a name can stand', async () => {
  const prompts = [{ id: 'long', name: LONG_WORD, text: TWENTY[0], collects: true }, { id: 'unnamed', text: `${LONG_WORD}${LONG_WORD}`, collects: true }];
  await open(prompts.map((prompt) => ({ type: 'add-prompt', prompt })), [
    { text: 'The post of somebody else.', author: 'Ada Kim', like: { prompt: TWENTY[0], cosine: 0.72 } },
    { text: `A post by a long name. ${LONG_WORD} ${'And so on. '.repeat(40)}`, author: LONG_WORD, authorUrl: '', site: LONG_HOST, url: `https://${LONG_HOST}/1`, like: { prompt: TWENTY[0], cosine: 0.72 } }
  ], { width: 320, height: 700 });
  const card = panel.locator('.card').first();
  try {
    expect(await misfits(), 'a card').toEqual([]);
    await card.getByRole('button', { name: 'More actions' }).click();
    const ignore = panel.getByRole('menuitem', { name: /^Ignore everything by Unbreak/ });
    await expect(ignore).toBeVisible();
    expect(await misfits('.menu'), 'the menu of a card').toEqual([]);
    await ignore.click();
    await expect(panel.locator('.notice')).toContainText(LONG_WORD);
    expect(await misfits('.notices'), 'a message').toEqual([]);
    await panel.locator('.notice').getByRole('button', { name: 'Undo' }).click();

    // An open card shows the names in full.
    await expect(card.locator('.author')).toHaveText(LONG_WORD);
    await card.focus();
    await panel.keyboard.press('Enter');
    await expect(card).toHaveClass(/is-open/);
    expect(await misfits(), 'an open card').toEqual([]);
    expect(await card.locator('.author, .site > span, .chip-name').evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth + 1).map(({ textContent }) => textContent))).toEqual([]);
    expect(await card.locator('.chip b').evaluate((number) => number.offsetHeight), 'the strength stays in one line').toBeLessThan(24);

    await panel.getByRole('group', { name: 'Filters' }).getByRole('button', { name: 'Author' }).click();
    expect(await misfits('.menu'), 'the menu of authors').toEqual([]);
    await panel.keyboard.press('Escape');
    // A site whose posts cannot be read is named above the pages. The worker tells everybody its real state soon after
    // it was asked: an invented one stays only after that.
    const status = await panel.evaluate(async () => {
      await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
      return new Promise((resolve) => { chrome.runtime.onMessage.addListener((message) => { if (message.type === 'STATUS') resolve(message.status); }); });
    });
    await extension.worker.evaluate((given) => chrome.runtime.sendMessage({ type: 'STATUS', status: given }), { ...status, troubledSites: [LONG_HOST] });
    await expect(panel.locator('.attention')).toContainText(LONG_HOST);
    expect(await misfits('.attention'), 'the line above the pages').toEqual([]);

    await extension.change(panel, { type: 'ignore', list: 'authors', value: LONG_WORD }, { type: 'ignore', list: 'links', value: `https://${LONG_HOST}/${LONG_WORD}` });
    for (const name of ['Prompts', 'Export', 'Settings']) {
      await panel.getByRole('tab', { name }).click();
      await settled();
      expect(await misfits(), name).toEqual([]);
    }
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});

test('the panel opens in the chosen colours, without a flash of the others', async () => {
  await open([{ type: 'set', name: 'theme', value: 'dark' }], [{ text: 'A post' }]);
  try {
    await panel.emulateMedia({ colorScheme: 'light' });
    await panel.addInitScript(() => {
      window.grounds = [];
      const look = () => {
        if (document.body) window.grounds.push(getComputedStyle(document.body).backgroundColor);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await panel.reload();
    await panel.locator('.card').waitFor();
    expect([...new Set(await panel.evaluate(() => window.grounds))]).toEqual(['rgb(9, 9, 11)']);

    // The button changes it at once, and the choice is kept.
    await panel.getByRole('button', { name: 'Use light colours' }).click();
    await expect(panel.locator('body')).toHaveCSS('background-color', 'rgb(250, 250, 250)');
    await expect(panel.getByRole('button', { name: 'Use dark colours' })).toBeFocused();
    await panel.reload();
    await expect(panel.locator('body')).toHaveCSS('background-color', 'rgb(250, 250, 250)');
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});

test.describe('a collection of 60 posts', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    await open([
      { type: 'add-prompt', prompt: { id: 'harbour', name: 'Harbour', text: TWENTY[0], collects: true } },
      { type: 'add-prompt', prompt: { id: 'garden', name: 'Garden', text: TWENTY[1], collects: false } }
    ], manyPosts(60).map((post, i) => ({ ...post, like: { prompt: TWENTY[0], cosine: i % 10 ? 0.72 : 0.6 }, favourite: i === 58 })));
  });
  test.afterAll(async () => extension.stop());
  test.afterEach(async () => {
    expect(extension.errors).toEqual([]);
  });

  /** What has the focus, whether that can be seen, and whether it is in the window. */
  const focus = () => panel.evaluate(() => {
    const element = document.activeElement;
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return {
      name: element === document.body ? 'the page' : element.getAttribute('aria-label') ?? element.textContent.trim(),
      canBeSeen: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2 && bottom > 0 && top < innerHeight && left >= 0 && right <= innerWidth
    };
  });

  test('Tab reaches every control once, one card for the whole list, and always shows where it is', async () => {
    const names = [];
    for (let step = 0; step < 40; step++) {
      await panel.keyboard.press('Tab');
      const { name, canBeSeen } = await focus();
      if (name === 'the page' || name === names[0]) break;
      expect(canBeSeen, name).toBe(true);
      names.push(name);
    }
    console.log(names.join(' | '));
    expect(names.slice(0, 10)).toEqual(['Collecting', 'Use dark colours', 'Posts54', 'Search posts, authors and sites', 'All 54', 'Only favourites: 1', 'Topic', 'Site', 'Author', '6 possible matches']);
    expect(names[10]).toMatch(/^Post by /);
    expect(names.filter((name) => name.startsWith('Post by '))).toHaveLength(1);
    expect(names.slice(-1)[0]).toMatch(/^Topic: /);
  });

  const filter = (name) => panel.getByRole('group', { name: 'Filters' }).getByRole('button', { name, exact: true });
  /** The button that has the focus, or the line of a menu. */
  const focused = () => panel.locator(':focus');

  test('a menu works with the keyboard and gives the focus back', async () => {
    const topic = filter('Topic');
    await topic.focus();
    await expect(topic).toHaveAttribute('aria-expanded', 'false');
    await panel.keyboard.press('Enter');
    await expect(topic).toHaveAttribute('aria-expanded', 'true');
    await expect(focused()).toHaveText(/^Any topic/);
    expect((await focus()).canBeSeen).toBe(true);
    const lines = await panel.getByRole('menuitemradio').allTextContents();
    await panel.keyboard.press('ArrowDown');
    await expect(focused()).toHaveText(lines[1]);
    await panel.keyboard.press('ArrowUp');
    await panel.keyboard.press('ArrowUp');
    await expect(focused()).toHaveText(lines.at(-1));
    await panel.keyboard.press('Home');
    await panel.keyboard.press('n');
    await expect(focused()).toHaveText(/^N/);
    await panel.keyboard.press('Escape');
    await expect(topic).toHaveAttribute('aria-expanded', 'false');
    await expect(topic).toBeFocused();
    await expect(panel.locator('.tab-count')).toHaveText('54');

    // Tab closes it too, and what is chosen is announced on the button.
    await panel.keyboard.press('Space');
    await panel.keyboard.press('Tab');
    await expect(panel.getByRole('menu')).toHaveCount(0);
    await topic.focus();
    await panel.keyboard.press('Enter');
    await panel.keyboard.press('ArrowDown');
    const chosen = (await focused().locator('.menu-label').textContent());
    await panel.keyboard.press('Enter');
    await expect(filter(`Topic: ${chosen}`)).toBeFocused();
    await panel.getByRole('button', { name: 'Clear filters' }).click();
  });

  test('a menu closes with a click on its button or elsewhere, and only one is open', async () => {
    await filter('Topic').click();
    await expect(panel.getByRole('menu')).toHaveCount(1);
    await filter('Topic').click();
    await expect(panel.getByRole('menu')).toHaveCount(0);
    await filter('Topic').click();
    await filter('Site').click();
    await expect(panel.getByRole('menu', { name: 'Site' })).toBeVisible();
    await expect(panel.getByRole('menu')).toHaveCount(1);
    await panel.getByRole('heading', { name: 'ScrollCollector' }).click();
    await expect(panel.getByRole('menu')).toHaveCount(0);
  });

  test('a long menu stays in the window and shows that it goes on', async () => {
    await panel.setViewportSize({ width: 320, height: 400 });
    await panel.locator('.card').first().getByRole('button', { name: /^Topic: / }).click();
    const menu = panel.getByRole('menu');
    const box = await menu.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(box.y + box.height).toBeLessThanOrEqual(400);
    expect(await menu.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await panel.keyboard.press('End');
    await expect(focused()).toBeInViewport();
    await panel.keyboard.press('Escape');
    await panel.setViewportSize({ width: 420, height: 800 });
  });

  test('a question keeps the focus inside and gives it back', async () => {
    await panel.locator('.card').first().focus();
    await panel.keyboard.press('End');
    await panel.keyboard.press('ArrowDown');
    await expect(focused()).toHaveText('Remove these 53 posts');
    await panel.keyboard.press('Enter');
    const question = panel.getByRole('dialog', { name: 'Remove these 53 posts?' });
    await expect(question).toContainText('1 favourite stays.');
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect((await focus()).canBeSeen).toBe(true);
    await panel.keyboard.press('Tab');
    await expect(question.getByRole('button', { name: 'Remove' })).toBeFocused();
    await panel.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(focused()).toHaveText('Remove these 53 posts');
    await expect(panel.locator('.tab-count')).toHaveText('54');
  });

  test('a message can be answered with the keyboard, and the focus returns', async () => {
    await panel.locator('.posts').evaluate((scroller) => { scroller.scrollTop = 0; });
    const card = panel.locator('.card').first();
    await card.focus();
    const removed = await card.getAttribute('aria-describedby');
    await panel.keyboard.press('Delete');
    const message = panel.locator('.notice');
    await expect(message).toContainText('Removed the post by');
    await expect(panel.locator('.tab-count')).toHaveText('53');
    await message.getByRole('button', { name: 'Undo' }).focus();
    expect((await focus()).canBeSeen).toBe(true);
    await panel.keyboard.press('Enter');
    await expect(message).toHaveCount(0);
    await expect(panel.locator('.tab-count')).toHaveText('54');
    expect((await focus()).name).toMatch(/^Post by /);
    await expect(panel.locator('.card').first()).toHaveAttribute('aria-describedby', removed);

    // The same with Ctrl+Z, wherever the focus is; but what was written in a text field since then comes first.
    await panel.locator('.card').first().focus();
    await panel.keyboard.press('Delete');
    await expect(panel.locator('.tab-count')).toHaveText('53');
    const search = panel.getByRole('searchbox');
    await search.focus();
    await panel.keyboard.type('x');
    await panel.keyboard.press('Control+z');
    await expect(search).toHaveValue('');
    await expect(message).toHaveCount(1);
    await filter('Site').focus();
    await panel.keyboard.press('Control+z');
    await expect(panel.locator('.tab-count')).toHaveText('54');
    await expect(message).toHaveCount(0);
  });

  test('tabs change with the arrow keys, and a page keeps what was typed and where it was', async () => {
    const search = panel.getByRole('searchbox');
    await search.fill('ferry');
    const found = await panel.locator('.tab-count').textContent();
    await panel.locator('.posts').evaluate((scroller) => { scroller.scrollTop = 700; });
    await settled();
    await panel.getByRole('tab', { name: 'Posts' }).focus();
    await panel.keyboard.press('ArrowRight');
    await expect(panel.getByRole('tab', { name: 'Prompts' })).toBeFocused();
    await expect(panel.getByRole('tab', { name: 'Prompts' })).toHaveAttribute('aria-selected', 'true');
    await expect(search).toBeHidden();
    await panel.keyboard.press('End');
    await expect(panel.getByRole('tab', { name: 'Settings' })).toBeFocused();
    await panel.keyboard.press('Home');
    await expect(panel.getByRole('tab', { name: 'Posts' })).toBeFocused();
    await expect(search).toHaveValue('ferry');
    await expect(panel.locator('.tab-count')).toHaveText(found);
    expect(await panel.locator('.posts').evaluate((scroller) => scroller.scrollTop)).toBe(700);
    await search.press('Escape');
  });

  test('pausing says so and offers to go on', async () => {
    const state = panel.locator('#reading-state');
    await state.focus();
    await panel.keyboard.press('Enter');
    await expect(state).toHaveText('Paused');
    await expect(state).toBeFocused();
    const line = panel.getByText('Paused: nothing is read or collected.');
    await expect(line).toBeVisible();
    await line.getByRole('button', { name: 'Continue' }).focus();
    await panel.keyboard.press('Enter');
    await expect(line).toHaveCount(0);
    await expect(state).toHaveText('Collecting');
    await expect(state).toBeFocused();
  });

  test('whatever opens can be read, in both themes', async () => {
    const card = panel.locator('.card').first();
    const readable = async (what) => {
      await settled();
      expect((await faint()).found, what).toEqual([]);
    };
    for (const theme of ['light', 'dark']) {
      await extension.change(panel, { type: 'set', name: 'theme', value: theme });
      for (const [name, button] of [['topic filter', filter('Topic')], ['author filter', filter('Author')], ['menu of a card', card.getByRole('button', { name: 'More actions' })], ['topic of a card', card.getByRole('button', { name: /^Topic: / })]]) {
        await button.click();
        await readable(`${name}, ${theme}`);
        await panel.keyboard.press('Escape');
      }
      await panel.locator('.card').first().focus();
      await panel.keyboard.press('Delete');
      await expect(panel.locator('.notice')).toHaveCount(1);
      await panel.locator('#reading-state').click();
      await expect(panel.locator('.attention')).toBeVisible();
      await readable(`message and paused, ${theme}`);
      await panel.locator('#reading-state').click();
      await panel.keyboard.press('Control+z');
      await panel.getByRole('searchbox').fill('no such word');
      await expect(panel.getByRole('heading', { name: 'Nothing found for “no such word”' })).toBeVisible();
      await readable(`nothing found, ${theme}`);
      await panel.getByRole('searchbox').press('Escape');
      await panel.locator('.card').first().focus();
      await panel.keyboard.press('End');
      await panel.getByRole('button', { name: /^Remove these/ }).click();
      await readable(`question, ${theme}`);
      await panel.keyboard.press('Escape');
      await panel.locator('.posts').evaluate((scroller) => { scroller.scrollTop = 0; });
    }
    await extension.change(panel, { type: 'set', name: 'theme', value: 'system' });
  });

  test('the letter of every site can be read, and the dot of every prompt be seen', async () => {
    const grounds = Array.from({ length: 400 }, (_, i) => siteColour(`site-${i}.example`));
    const dots = Array.from({ length: MAXIMUM_PROMPTS }, (_, i) => promptColour(i));
    expect(new Set(grounds).size).toBeGreaterThan(200);
    const [letters, dark, light] = await panel.evaluate(([sites, prompts]) => {
      const brush = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      const luminance = (colour) => {
        brush.fillStyle = colour;
        brush.fillRect(0, 0, 1, 1);
        const [red, green, blue] = [...brush.getImageData(0, 0, 1, 1).data].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const least = (colours, other) => Math.min(...colours.map(luminance).map((value) => (Math.max(value, luminance(other)) + 0.05) / (Math.min(value, luminance(other)) + 0.05)));
      return [least(sites, '#ffffff'), least(prompts, '#131316'), least(prompts, '#ffffff')];
    }, [grounds, dots]);
    console.log(`least contrast: letters ${letters.toFixed(2)}, dots ${dark.toFixed(2)} on dark and ${light.toFixed(2)} on light cards`);
    expect(letters).toBeGreaterThanOrEqual(4.5);
    expect(Math.min(dark, light)).toBeGreaterThanOrEqual(3);
  });

  /** A message of the worker that some posts have changed, although nothing about them has. */
  const sayChanged = () => extension.worker.evaluate(() => chrome.runtime.sendMessage({ type: 'CHANGED', rows: [1, 2, 3, 60] }).catch(() => undefined));

  test('nothing in the page is touched when nothing has changed', async () => {
    await panel.locator('.card').nth(1).focus();
    await settled();
    await panel.evaluate(() => {
      window.touched = [];
      const watcher = new MutationObserver((records) => window.touched.push(...records.map(({ type, target, attributeName }) => `${type} ${attributeName ?? ''} ${(target.parentElement ?? target).className}: ${target.textContent.slice(0, 60)}`)));
      watcher.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    for (let i = 0; i < 3; i++) {
      await sayChanged();
      await panel.waitForTimeout(150);
    }
    await settled();
    expect(await panel.evaluate(() => window.touched)).toEqual([]);
  });

  test('an open menu, the focus and typed text survive a change', async () => {
    const arrive = (text) => panel.evaluate((given) => chrome.runtime.sendMessage({ type: 'RESTORE_POSTS', posts: [{ key: `u:${given}`, site: 'example.com', url: '', author: 'New Person', text: given, at: Date.now(), favourite: true }] }), text);
    const count = panel.locator('.tab-count');

    const more = panel.locator('.card').nth(1).getByRole('button', { name: 'More actions' });
    await more.click();
    await panel.keyboard.press('ArrowDown');
    await expect(focused()).toHaveText('Copy link');
    await arrive('A post that comes while a menu is open');
    await expect(count).toHaveText('55');
    await expect(panel.getByRole('menu')).toBeVisible();
    await expect(focused()).toHaveText('Copy link');
    await panel.keyboard.press('Escape');
    await expect(focused()).toHaveAttribute('aria-label', 'More actions');

    const search = panel.getByRole('searchbox');
    await search.fill('garden ferry');
    await search.evaluate((field) => field.setSelectionRange(6, 6));
    const before = Number(await count.textContent());
    await arrive('A garden near the ferry');
    await expect(count).toHaveText(String(before + 1));
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('garden ferry');
    expect(await search.evaluate((field) => field.selectionStart)).toBe(6);
    await search.press('Escape');

    await filter('Author').click();
    const field = panel.getByRole('combobox', { name: 'Find an author' });
    await field.pressSequentially('person');
    await expect(panel.getByRole('option')).toHaveCount(1);
    await arrive('One more while the authors are open');
    await expect(panel.getByRole('option')).toContainText('3');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('person');
    await panel.keyboard.press('Escape');
    await expect(filter('Author')).toBeFocused();
  });
});
