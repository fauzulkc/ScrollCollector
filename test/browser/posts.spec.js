/** The Posts page in the real browser: a list of any length, what a card says and does, and how it looks. */
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';

/** @typedef {Awaited<ReturnType<typeof startExtension>>} Extension */
/** @typedef {import('@playwright/test').Page} Page */

const STARTED = { type: 'set', name: 'hasStarted', value: true };
const HARBOUR = 'news about the harbour and its ferries';
const BREAD = 'baking bread at home';
const prompt = (id, text, fields = {}) => ({ type: 'add-prompt', prompt: { id, name: `About ${id}`, text, collects: true, ...fields } });

/** @type {Extension} */
let extension;
/** @type {Page} */
let panel;

/** @param {{ width?: number, height?: number }} size @param {object[]} changes @param {import('./helpers/seed.js').SeedPost[]} entries */
async function open({ width = 420, height = 800 }, changes, entries) {
  extension = await startExtension({ viewport: { width, height } });
  panel = await extension.openPanel();
  await extension.change(panel, STARTED, ...changes);
  if (entries.length) await seed(panel, entries);
  // The tabs are there before the posts, and the search box is not.
  await (entries.length ? panel.getByRole('searchbox') : panel.getByRole('tab', { name: 'Posts' })).waitFor();
}

/** Many posts, half of which match a prompt more or less. @param {number} count */
const posts = (count) => manyPosts(count).map((post, i) => ({ ...post, like: { prompt: HARBOUR, cosine: 0.55 + (i % 10) / 40 } }));

/** Whatever was going to be drawn has been drawn. */
const settled = () => panel.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))); }));

/** Posts that arrive while the panel is open. @param {...object} entries */
async function arrive(...entries) {
  const answer = await panel.evaluate((given) => chrome.runtime.sendMessage({ type: 'RESTORE_POSTS', posts: given }), entries.map((post, i) => ({ key: `u:arrived ${post.text}`, site: 'example.com', url: `https://example.com/${i}`, author: 'New Person', at: Date.now(), ...post })));
  expect(answer.ok).toBe(true);
}

const scrollTo = (place) => panel.evaluate((top) => { document.querySelector('.posts').scrollTop = top; }, place);
const scrollTop = () => panel.evaluate(() => document.querySelector('.posts').scrollTop);
/** How many posts the list has, says its tab. */
const listed = async () => Number((await panel.locator('.tab-count').textContent()).replace(/,/g, ''));
const middle = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
const card = (text) => panel.locator('.card', { hasText: text });
const filterButton = (name) => panel.locator('.filter-line').getByRole('button', { name, exact: true });

test.describe('a collection of 10,000 posts', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => open({}, [], posts(10_000)));
  test.afterAll(async () => extension.stop());
  test.afterEach(async () => {
    expect(extension.errors).toEqual([]);
    await panel.setViewportSize({ width: 420, height: 800 });
  });

  test('keeps only the cards near the window in the page, in one to four columns', async () => {
    await expect(panel.getByRole('tab', { name: 'Posts' })).toHaveText('Posts10,000');
    await expect(panel.getByText('10,000 posts of at most 10,000 are stored. The collection is full: posts that no prompt matches any more go first, then the oldest.')).toBeVisible();
    for (const [width, columns] of [[420, 1], [640, 2], [960, 3], [1400, 4], [2200, 4]]) {
      await panel.setViewportSize({ width, height: 1000 });
      await scrollTo(200_000);
      await settled();
      const found = await panel.evaluate(() => ({ nodes: document.querySelectorAll('*').length, lefts: new Set([...document.querySelectorAll('.card')].map((element) => Math.round(element.getBoundingClientRect().left))).size }));
      expect(found.lefts, `columns at ${width}`).toBe(columns);
      expect(found.nodes, `nodes at ${width}`).toBeLessThan(3000);
      console.log(`${width} px: ${found.nodes} nodes`);
    }
  });

  test('shows no gap after fast scrolling, and the scrollbar stays where it is', async () => {
    const { gaps, heights } = await panel.evaluate(async () => {
      const scroller = document.querySelector('.posts');
      const frame = () => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      const hasGap = () => {
        const view = scroller.getBoundingClientRect();
        const boxes = [...document.querySelectorAll('.cell, .filters')].map((cell) => cell.getBoundingClientRect());
        return Math.min(...boxes.map(({ top }) => top)) > view.top || Math.max(...boxes.map(({ bottom }) => bottom)) < view.bottom - 13;
      };
      const found = { gaps: 0, heights: [scroller.scrollHeight] };
      for (const share of [0.5, 0.1, 0.9, 0.3, 1, 0.77, 0]) {
        scroller.scrollTop = share * scroller.scrollHeight;
        for (let step = 0; step < 25; step++) {
          await frame();
          if (hasGap()) found.gaps++;
          scroller.scrollTop += share > 0.6 ? -900 : 900;
        }
        found.heights.push(scroller.scrollHeight);
      }
      return found;
    });
    expect(gaps).toBe(0);
    expect(Math.max(...heights) / Math.min(...heights)).toBeLessThan(1.03);
  });

  test('moves exactly as far as the wheel turns, up and down', async () => {
    await scrollTo(600_000);
    await settled();
    await panel.mouse.move(200, 500);
    for (const step of [-250, 250]) {
      for (let turn = 0; turn < 12; turn++) {
        const before = await panel.evaluate(() => {
          const watched = document.elementFromPoint(200, 420)?.closest('.cell') ?? document.querySelectorAll('.cell')[3];
          watched.id = 'watched';
          return watched.getBoundingClientRect().top;
        });
        await panel.mouse.wheel(0, step);
        await settled();
        const after = await panel.evaluate(() => {
          const watched = document.getElementById('watched');
          const { top } = watched.getBoundingClientRect();
          watched.removeAttribute('id');
          return top;
        });
        expect(Math.abs(after - before + step), `turn ${turn} of ${step}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('leaves what somebody reads where it is when posts arrive, and offers them', async () => {
    await scrollTo(300_000);
    await settled();
    const watch = () => panel.evaluate(() => {
      const view = document.querySelector('.posts').getBoundingClientRect();
      return [...document.querySelectorAll('.card')].map((element) => ({ text: element.querySelector('.text').id, top: element.getBoundingClientRect().top })).filter(({ top }) => top > view.top && top < view.bottom);
    });
    const before = await watch();
    await arrive({ text: 'The first new post.' }, { text: 'The second new post.' });
    await expect(panel.getByRole('button', { name: '2 new posts' })).toBeVisible();
    await settled();
    expect((await watch()).map(({ text }) => text)).toEqual(before.map(({ text }) => text));
    (await watch()).forEach(({ top }, i) => expect(Math.abs(top - before[i].top)).toBeLessThanOrEqual(1));

    await panel.getByRole('button', { name: '2 new posts' }).click();
    await expect(card('The second new post.')).toBeInViewport();
    await expect(card('The second new post.')).toBeFocused();
    await expect(panel.getByRole('button', { name: /new post/ })).toHaveCount(0);

    // Whoever looks at the top sees them come.
    await scrollTo(0);
    await panel.evaluate(() => document.activeElement.blur());
    await panel.mouse.move(5, 5);
    await arrive({ text: 'The third new post.' });
    await expect(card('The third new post.')).toBeInViewport();
    expect(await scrollTop()).toBe(0);
    await expect(panel.getByRole('button', { name: /new post/ })).toHaveCount(0);
  });

  test('does not move when posts arrive, whatever part of a card is at the upper edge', async () => {
    const places = () => panel.evaluate(() => Object.fromEntries([...document.querySelectorAll('.card .text')].map((text) => [text.id, text.getBoundingClientRect().top])));
    await panel.mouse.move(5, 5);
    await panel.evaluate(() => document.activeElement.blur());
    for (let i = 0; i < 8; i++) {
      await scrollTo(300_000 + i * 45);
      await settled();
      const [before, number] = [await places(), await listed()];
      await arrive({ text: `Arrival ${i}` });
      await expect.poll(listed).toBe(number + 1);
      await settled();
      const after = await places();
      const shifts = Object.keys(before).filter((id) => id in after).map((id) => Math.abs(after[id] - before[id]));
      expect(shifts.length).toBeGreaterThan(3);
      expect(Math.max(...shifts), `${i * 45} px further`).toBeLessThanOrEqual(1);
    }
  });

  test('keeps the place while another page is shown and when the panel gets wider', async () => {
    await panel.mouse.move(5, 5);
    await panel.evaluate(() => document.activeElement.blur());
    await scrollTo(250_000);
    await settled();
    const watched = panel.locator(`#${await panel.evaluate(() => [...document.querySelectorAll('.card .text')].find((text) => text.getBoundingClientRect().top > 300).id)}`);
    const place = () => watched.evaluate((text) => text.closest('.cell').getBoundingClientRect().top);
    const [before, number] = [await place(), await listed()];
    // The list is still moving when somebody clicks: the browser reports that only when the page is hidden.
    await panel.evaluate(() => {
      document.querySelector('.posts').scrollTop += 37;
      document.getElementById('tab-settings').click();
    });
    await arrive({ text: 'It came while the settings were open.' }, { text: 'And this one too.' });
    await expect.poll(listed).toBe(number + 2);
    await panel.getByRole('tab', { name: 'Posts' }).click();
    // Eight have come before, and nobody was at the top since.
    await expect(panel.getByRole('button', { name: '10 new posts' })).toBeVisible();
    await settled();
    expect(Math.abs(await place() - (before - 37))).toBeLessThanOrEqual(1);

    // The card at the upper edge stays there. Back in one column, the card that was beside it may come first.
    await watched.evaluate((text) => text.closest('.cell').scrollIntoView());
    await settled();
    const edge = await place();
    await panel.setViewportSize({ width: 900, height: 800 });
    await settled();
    expect(Math.abs(await place() - edge)).toBeLessThanOrEqual(1);
    await panel.setViewportSize({ width: 420, height: 800 });
    await settled();
    await expect(watched).toBeInViewport();
  });

  test('puts the next post under the pointer when one is removed, wherever the list is', async () => {
    await scrollTo(150_000);
    await settled();
    // The topmost card whose button can be seen.
    const button = panel.getByRole('button', { name: 'Remove' });
    const at = await button.evaluateAll((buttons) => {
      const { top } = document.querySelector('.posts').getBoundingClientRect();
      const first = buttons.find((element) => element.getBoundingClientRect().top > top);
      const { x, y, width, height } = first.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    const underPointer = () => panel.evaluate(({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      return element.closest('[aria-label="Remove"]') && Number(element.closest('.card').querySelector('.text').id.slice(5));
    }, at);
    const number = await listed();
    const room = panel.getByText(' are stored. The collection is full: ');
    const roomBefore = await room.textContent();
    let last = await underPointer();
    for (let i = 0; i < 3; i++) {
      await panel.mouse.click(at.x, at.y);
      await expect(panel.locator(`#text-${last}`)).toHaveCount(0);
      await settled();
      // The posts are numbered from the oldest: the next one down the list has a lower number.
      expect(await underPointer()).toBe(last - 1);
      last--;
    }
    await expect(room, 'how much room is left').toContainText(`${(number - 3).toLocaleString('en')} posts`);
    await panel.keyboard.press('Control+z');
    await expect(panel.locator(`#text-${last + 1}`)).toHaveCount(1);
    for (let i = 0; i < 2; i++) await panel.keyboard.press('Control+z');
    await expect.poll(listed).toBe(number);
    await expect(room).toHaveText(roomBefore);
  });

  test('opens a list as long as the number beside every filter says', async () => {
    const everything = await listed();
    const number = (text) => Number(/[\d,]+$/.exec(text.trim())[0].replace(/,/g, ''));
    /** Opens a filter's menu, picks a line, and compares its number with the list. */
    const pick = async (filter, line) => {
      await filterButton(filter).click();
      const item = panel.getByRole('menuitemradio').nth(line);
      const promised = number(await item.textContent());
      await item.click();
      expect(await listed(), `${filter} ${line}`).toBe(promised);
      return promised;
    };
    await scrollTo(400_000);
    expect(await pick('Site', 2)).toBeGreaterThan(1000);
    expect(await scrollTop(), 'another list starts at the top').toBe(0);
    expect(await pick('Topic', 1)).toBeGreaterThan(0);
    // The numbers of the other filters count what is left under these two.
    const favourites = panel.getByRole('button', { name: 'Only favourites' });
    const promised = number(await favourites.textContent());
    await favourites.click();
    expect(await listed()).toBe(promised);
    expect(await panel.locator('.card').count()).toBeGreaterThan(0);

    await panel.getByRole('button', { name: 'Clear filters' }).click();
    await expect(favourites).toBeFocused();
    expect(await listed()).toBe(everything);

    await filterButton('Author').click();
    const kim = panel.getByRole('option', { name: 'Joada Kim' }).first();
    const byKim = number(await kim.textContent());
    await kim.click();
    expect(await listed()).toBe(byKim);
    await expect(panel.locator('.author').first()).toHaveText('Joada Kim');
    await panel.getByRole('button', { name: 'Clear filters' }).click();
  });

  test('finds words in any order, and keeps the filters while somebody types', async () => {
    const search = panel.getByRole('searchbox');
    const shown = panel.locator('.tab-count');
    await filterButton('Site').click();
    await panel.getByRole('menuitemradio', { name: 'GitHub' }).click();
    const all = await shown.textContent();
    await search.fill('garden  wait ferry');
    const found = await shown.textContent();
    expect(found).not.toBe(all);
    await search.fill('FERRY garden wait');
    await expect(shown).toHaveText(found);
    await expect(panel.getByRole('button', { name: 'Site: GitHub' })).toBeVisible();
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(shown).toHaveText(all);
    await panel.getByRole('button', { name: 'Clear filters' }).click();
  });

  test('has the search box one key away, and shortcuts do nothing while somebody types', async () => {
    const search = panel.getByRole('searchbox');
    await scrollTo(200_000);
    await panel.locator('.card').nth(3).focus();
    await panel.keyboard.press('/');
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport();
    await panel.keyboard.type('a/b c');
    await expect(search).toHaveValue('a/b c');
    await panel.keyboard.press('Delete');
    await panel.keyboard.press('Home');
    await panel.keyboard.press('Delete');
    await expect(search).toHaveValue('/b c');
    await expect(panel.locator('.notice')).toHaveCount(0);
    // Escape empties the field first. Then it leads to the list, from there and from every filter.
    await panel.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await panel.keyboard.press('Escape');
    await expect(panel.locator('.card').first()).toBeFocused();
    await filterButton('Site').focus();
    await panel.keyboard.press('Escape');
    await expect(panel.locator('.card').first()).toBeFocused();
  });

  test('answers every key at once', async () => {
    const series = () => panel.evaluate(async () => {
      const field = document.querySelector('input[type=search]');
      field.focus();
      const text = 'garden wait ferry';
      const found = [];
      for (let length = 1; length <= text.length; length++) {
        await new Promise((resolve) => { setTimeout(resolve, 30); });
        field.value = text.slice(0, length);
        const from = performance.now();
        field.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await new Promise((resolve) => { queueMicrotask(() => queueMicrotask(resolve)); });
        found.push(performance.now() - from);
      }
      return found;
    });
    // A key makes the same work every time. The shortest time is the one that other programs have disturbed least.
    const times = await series();
    for (let i = 1; i < 5; i++) (await series()).forEach((time, key) => { times[key] = Math.min(times[key], time); });
    await panel.getByRole('searchbox').press('Escape');
    console.log(`one key: ${times.map((time) => time.toFixed(1)).join(' ')} ms`);
    // The budget is 16 ms; a shared computer gets twice as much.
    expect(middle(times)).toBeLessThan(32);
  });

  test('applies a changed prompt at once', async () => {
    await extension.change(panel, prompt('harbour', HARBOUR));
    const pill = panel.getByRole('button', { name: /^About harbour/ });
    await expect(pill).toBeVisible();
    const times = [];
    for (const strictness of ['more', 'fewer', 'more', 'fewer', 'more', 'balanced']) {
      await panel.waitForTimeout(600); // the worker tidies the collection after a change
      times.push(await panel.evaluate(async (value) => {
        const number = () => document.querySelector('.pill:nth-child(2) b').textContent;
        const before = number();
        const from = performance.now();
        const drawn = new Promise((resolve) => {
          new MutationObserver((_, watcher) => {
            if (number() === before) return;
            watcher.disconnect();
            resolve(performance.now());
          }).observe(document.body, { subtree: true, childList: true, characterData: true });
        });
        await chrome.runtime.sendMessage({ type: 'CHANGE_SETTINGS', change: { type: 'set', name: 'strictness', value } });
        return (await drawn) - from;
      }, strictness));
    }
    console.log(`a changed setting: ${times.map((time) => Math.round(time)).join(' ')} ms, from the click to the drawn list`);
    // The budget is 150 ms; a shared computer gets more.
    expect(middle(times)).toBeLessThan(1000);
  });
});

test('opens 2,000 posts at once', async () => {
  await open({}, [prompt('harbour', HARBOUR)], posts(2_000));
  try {
    await panel.addInitScript(() => {
      new MutationObserver((_, watcher) => {
        if (!document.querySelector('.card')) return;
        watcher.disconnect();
        window.drawnAfter = performance.now();
      }).observe(document, { childList: true, subtree: true });
    });
    const times = [];
    for (let i = 0; i < 5; i++) {
      await panel.reload();
      await panel.locator('.card').first().waitFor();
      times.push(await panel.evaluate(() => window.drawnAfter));
    }
    console.log(`2,000 posts: ${times.map((time) => Math.round(time)).join(' ')} ms until the list is drawn`);
    // The budget is 500 ms; a shared computer gets more.
    expect(middle(times)).toBeLessThan(1000);
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});

test.describe('the cards', () => {
  test.describe.configure({ mode: 'serial' });
  const LONG = 'The harbour ferry has a new timetable. '.repeat(30);
  test.beforeAll(async () => {
    const day = 24 * 60 * 60 * 1000;
    const matching = Array.from({ length: 40 }, (_, i) => ({
      text: `Post number ${i}. ${i % 5 === 0 ? LONG : 'Something short about the ferry.'}`,
      author: ['Ada Kim', 'Sam Hill', 'Joan Smith'][i % 3],
      at: Date.now() - (40 - i) * day / 10,
      favourite: i === 20 || i === 30,
      like: { prompt: i % 4 === 3 ? BREAD : HARBOUR, cosine: 0.72 }
    }));
    await open({}, [prompt('harbour', HARBOUR), prompt('bread', BREAD)], [
      { text: 'It matched a prompt that is gone.', collected: true, author: 'Old Friend' },
      { text: 'Perhaps about the harbour.', like: { prompt: HARBOUR, cosine: 0.6 }, author: 'Lena Ortiz' },
      { text: 'Perhaps about bread.', like: { prompt: BREAD, cosine: 0.6 }, author: 'Lena Ortiz' },
      ...matching
    ]);
    // Links open in new tabs; nothing leaves this computer.
    await extension.context.route(/^https?:/, (route) => route.fulfill({ contentType: 'text/html', body: '<title>The post</title>' }));
  });
  test.afterAll(async () => extension.stop());
  test.beforeEach(async () => {
    await scrollTo(0);
    await panel.locator('.card').first().focus();
  });
  test.afterEach(async () => {
    expect(extension.errors).toEqual([]);
  });

  const notice = () => panel.locator('.notice').last();
  /** The text of the card that has the focus. */
  const focusedText = () => panel.evaluate(() => document.activeElement?.closest('.card')?.querySelector('.text').textContent.slice(0, 16) ?? '');
  /** Everything that is stored about the posts. */
  const stored = () => panel.evaluate(async () => {
    const database = await new Promise((resolve) => { const opening = indexedDB.open('scrollcollector'); opening.onsuccess = () => resolve(opening.result); });
    const all = await new Promise((resolve) => { const asking = database.transaction('posts').objectStore('posts').getAll(); asking.onsuccess = () => resolve(asking.result); });
    database.close();
    return all.map(({ vector, ...facts }) => facts);
  });

  test('arrow keys, Home, End and Page keys move through them and never change a post', async () => {
    const before = await stored();
    await expect.poll(focusedText).toBe('Post number 39. ');
    for (const [key, text] of [['ArrowDown', 'Post number 38. '], ['ArrowDown', 'Post number 37. '], ['ArrowUp', 'Post number 38. '], ['ArrowRight', 'Post number 38. '], ['ArrowLeft', 'Post number 38. '], ['End', 'Post number 0. T'], ['Home', 'Post number 39. ']]) {
      await panel.keyboard.press(key);
      await expect.poll(focusedText, key).toBe(text);
      await expect(panel.locator(':focus')).toBeInViewport({ ratio: 0.9 });
    }
    // The first cards bring the filters back.
    expect(await scrollTop()).toBe(0);
    await panel.keyboard.press('PageDown');
    const further = Number(/\d+/.exec(await focusedText())[0]);
    expect(further).toBeLessThan(38);
    expect(further).toBeGreaterThan(30);
    await panel.keyboard.press('PageUp');
    await expect.poll(focusedText).toBe('Post number 39. ');
    expect(await stored()).toEqual(before);
  });

  test('Enter shows more, Space marks a favourite, Escape goes back to the card, Ctrl+Enter opens the post', async () => {
    const long = card('Post number 35.');
    await long.focus();
    const top = await long.evaluate((element) => element.getBoundingClientRect().top);
    await panel.keyboard.press('Enter');
    await expect(long.getByRole('button', { name: 'Show less' })).toBeVisible();
    expect(await long.locator('.text').evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(300);
    expect(await long.evaluate((element) => element.getBoundingClientRect().top)).toBe(top);
    await panel.keyboard.press('Enter');
    await expect(long.getByRole('button', { name: 'Show more' })).toBeVisible();
    await expect(long).toBeFocused();

    await panel.keyboard.press(' ');
    await expect(long.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'true');
    await expect(long).toBeFocused();
    await panel.keyboard.press('Tab');
    await expect(long.locator('.author')).toBeFocused();
    await panel.keyboard.press('Escape');
    await expect(long).toBeFocused();
    await panel.keyboard.press(' ');
    await expect(long.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'false');

    const opening = extension.context.waitForEvent('page');
    await panel.keyboard.press('Control+Enter');
    const page = await opening;
    expect(page.url()).toMatch(/^https:\/\/x\.com\//);
    await page.close();
    // A card with nothing hidden has nothing to show.
    await expect(card('Post number 36.').getByRole('button', { name: 'Show more' })).toHaveCount(0);
  });

  test('a removed post goes, the next one has the focus, and Undo brings it back to its place', async () => {
    const all = await listed();
    await panel.keyboard.press('ArrowDown');
    await panel.keyboard.press('Delete');
    await expect(card('Post number 38.')).toHaveCount(0);
    await expect.poll(focusedText).toBe('Post number 37. ');
    await expect(notice()).toContainText('Removed the post by Joan Smith.');
    expect(await listed()).toBe(all - 1);
    await panel.keyboard.press('Control+z');
    await expect(card('Post number 38.')).toBeFocused();
    expect(await listed()).toBe(all);
    await expect(panel.getByRole('status').getByText('The post is back.')).toHaveCount(1);

    // The button does the same.
    await card('Post number 38.').getByRole('button', { name: 'Remove' }).click();
    await expect(card('Post number 38.')).toHaveCount(0);
    expect((await focusedText())).toBe('Post number 37. ');
    await notice().getByRole('button', { name: 'Undo' }).click();
    await expect(card('Post number 38.')).toBeFocused();
  });

  test('the post that came back is in view, however far away somebody is, and the focus only goes there from the list', async () => {
    await panel.keyboard.press('Delete');
    await expect(card('Post number 39.')).toHaveCount(0);
    await panel.keyboard.press('End');
    await expect.poll(focusedText).toBe('Post number 0. T');
    await panel.keyboard.press('Control+z');
    await expect(card('Post number 39.')).toBeFocused();
    await expect(card('Post number 39.')).toBeInViewport({ ratio: 0.9 });

    await panel.keyboard.press('Delete');
    await expect(card('Post number 39.')).toHaveCount(0);
    await scrollTo(3000);
    const all = panel.getByRole('button', { name: /^All/ });
    await all.evaluate((pill) => pill.focus({ preventScroll: true }));
    await panel.keyboard.press('Control+z');
    await expect(card('Post number 39.')).toBeInViewport({ ratio: 0.9 });
    await expect(all).toBeFocused();
  });

  test('Backspace removes nothing, and a key that is held down removes one post', async () => {
    const all = await listed();
    await panel.keyboard.press('Backspace');
    await panel.keyboard.down('Delete');
    for (let i = 0; i < 20; i++) await panel.keyboard.down('Delete'); // the keyboard repeats it
    await panel.keyboard.up('Delete');
    await expect(card('Post number 39.')).toHaveCount(0);
    await settled();
    expect(await listed()).toBe(all - 1);
    await panel.keyboard.press('Control+z');
    await expect.poll(listed).toBe(all);
  });

  test('Space after a click scrolls on, as on any page, and with the focus ring it marks', async () => {
    const short = card('Post number 38.');
    await short.locator('.text').click();
    await expect(short).toBeFocused();
    await panel.keyboard.press(' ');
    await expect.poll(scrollTop).toBeGreaterThan(200);
    await expect(short.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'false');
    await panel.keyboard.press('ArrowDown');
    const marked = panel.locator('.card:focus');
    await expect(marked).toHaveCount(1);
    await panel.keyboard.press(' ');
    await expect(marked.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'true');
    await panel.keyboard.press(' ');
    await expect(marked.getByRole('button', { name: 'Favourite' })).toHaveAttribute('aria-pressed', 'false');
    await expect(notice()).toContainText(/^The post by .+ is no longer a favourite\./);
  });

  test('ignoring an author says how many posts are hidden and can be undone', async () => {
    const all = await listed();
    const first = card('Post number 39.');
    await first.getByRole('button', { name: 'More actions' }).click();
    await panel.getByRole('menuitem', { name: 'Ignore everything by Ada Kim' }).click();
    // 14 posts are by Ada Kim; the favourite stays.
    await expect(notice()).toContainText('Ignoring everybody called Ada Kim. 13 posts are hidden.');
    expect(await listed()).toBe(all - 13);
    await expect(first).toHaveCount(0);
    expect(await focusedText()).not.toBe('');
    await notice().getByRole('button', { name: 'Undo' }).click();
    await expect(first).toBeVisible();
    expect(await listed()).toBe(all);
  });

  test('the topic can be chosen, and chosen by the model again', async () => {
    const first = card('Post number 39.');
    const topic = first.getByRole('button', { name: /^Topic: / });
    const computed = await topic.getAttribute('aria-label');
    await topic.focus();
    await panel.keyboard.press('Enter');
    await panel.keyboard.press('w');
    await panel.keyboard.press('Enter');
    await expect(topic).toHaveAttribute('aria-label', 'Topic: Weather, chosen by you');
    await expect(topic).toBeFocused();
    await panel.keyboard.press('Enter');
    await expect(panel.getByRole('menuitemradio', { name: 'Weather' })).toHaveAttribute('aria-checked', 'true');
    await panel.keyboard.press('Home');
    await expect(panel.locator(':focus')).toHaveText('Automatic');
    await panel.keyboard.press('Enter');
    await expect(topic).toHaveAttribute('aria-label', computed);
  });

  test('a post that leaves a filtered list hands the focus on, and the message brings it back', async () => {
    await panel.getByRole('button', { name: /^Only favourites/ }).click();
    expect(await listed()).toBe(2);
    await panel.keyboard.press('Escape'); // from the filters to the list
    await expect.poll(focusedText).toBe('Post number 30. ');
    await panel.keyboard.press(' ');
    await expect.poll(focusedText).toBe('Post number 20. ');
    await expect(notice()).toContainText('The post by Ada Kim is no longer a favourite, so it left this list.');
    // The last one: the list says that it is empty, and the way out has the focus.
    await panel.keyboard.press(' ');
    await expect(panel.getByRole('heading', { name: 'No post fits these filters' })).toBeVisible();
    await expect(panel.locator('.nothing').getByRole('button', { name: 'Clear filters' })).toBeFocused();
    for (let i = 0; i < 2; i++) await panel.keyboard.press('Control+z');
    await expect(panel.locator('.card')).toHaveCount(2);
    await panel.locator('.filter-line').getByRole('button', { name: 'Clear filters' }).click();
  });

  test('"Remove these" names the number, removes exactly the listed posts, and can be undone', async () => {
    const before = await stored();
    // Under a prompt and with words: whatever is not listed stays.
    await panel.getByRole('button', { name: /^About bread/ }).click();
    await panel.getByRole('searchbox').fill('post number 1');
    expect(await listed()).toBe(4); // 11, 15, 19 and 31
    await panel.getByRole('searchbox').press('Enter');
    await panel.getByRole('button', { name: 'Remove these 4 posts' }).click();
    const question = panel.getByRole('dialog');
    await expect(question).toContainText('Remove these 4 posts?');
    await question.getByRole('button', { name: 'Remove' }).click();
    await expect(notice()).toContainText('Removed 4 posts.');
    await expect(panel.getByRole('heading', { name: /^Nothing found for/ })).toBeVisible();
    expect(await panel.evaluate(() => document.activeElement === document.body)).toBe(false);
    const after = await stored();
    expect(before.filter(({ row }) => !after.some((post) => post.row === row)).map(({ text }) => text.slice(0, 15))).toEqual(['Post number 11.', 'Post number 15.', 'Post number 19.', 'Post number 31.']);
    await notice().getByRole('button', { name: 'Undo' }).click();
    await expect(panel.locator('.card')).toHaveCount(4);
    expect((await stored()).sort((a, b) => a.row - b.row)).toEqual(before);
    await panel.locator('.filter-line').getByRole('button', { name: 'Clear filters' }).click();
    await panel.getByRole('button', { name: /^All/ }).click();
  });

  test('the number on every prompt is the list it opens, also under other filters', async () => {
    const search = panel.getByRole('searchbox');
    for (const words of ['', 'number 1', 'number 2 short']) {
      await search.fill(words);
      for (const name of [/^About harbour/, /^About bread/, /^All/]) {
        const pill = panel.getByRole('button', { name });
        const promised = Number(await pill.locator('b').textContent());
        expect(promised).toBeGreaterThan(0);
        await pill.click();
        expect(await listed(), `${name} with "${words}"`).toBe(promised);
        expect(await search.inputValue()).toBe(words);
      }
    }
    await search.fill('');
  });

  test('possible matches and posts collected earlier wait below the list', async () => {
    await panel.keyboard.press('End');
    const possible = panel.getByRole('button', { name: /^Possible matches \(2\)/ });
    await expect(possible).toHaveAttribute('aria-expanded', 'false');
    await expect(card('Perhaps about bread.')).toHaveCount(0);
    await panel.keyboard.press('ArrowDown');
    await expect(panel.locator(':focus')).toHaveText(/^Remove these/);
    await panel.keyboard.press('ArrowDown');
    await expect(possible).toBeFocused();
    await panel.keyboard.press('Enter');
    await expect(possible).toBeFocused();
    await expect(card('Perhaps about bread.')).toContainText('Possible match for');
    await panel.keyboard.press('ArrowDown');
    await expect.poll(focusedText).toBe('Perhaps about br');
    const earlier = panel.getByRole('button', { name: /^1 collected earlier no longer matches your prompts/ });
    await earlier.click();
    await expect(card('It matched a prompt')).toContainText('Collected earlier, no match now');
    // Under a prompt only its own possible matches are left.
    await panel.getByRole('button', { name: /^About harbour/ }).click();
    expect(await scrollTop()).toBe(0);
    await expect(panel.getByRole('button', { name: /^Possible matches \(1\)/ })).toHaveCount(0); // further down, not in the page
    await panel.locator('.card').first().focus();
    await panel.keyboard.press('End');
    await expect(card('Perhaps about the harbour.')).toBeVisible();
    await expect(earlier).toHaveCount(0);
    await panel.getByRole('button', { name: /^All/ }).click();
  });
});

test('whoever goes through the possible matches one by one stays among them', async () => {
  const day = 24 * 60 * 60 * 1000;
  const entries = (name, count, cosine) => Array.from({ length: count }, (_, i) => ({ text: `${name} ${i}.`, author: 'Ada Kim', at: Date.now() - (count - i) * day / 10, like: { prompt: HARBOUR, cosine } }));
  await open({}, [prompt('harbour', HARBOUR)], [...entries('Perhaps', 40, 0.6), ...entries('Sure', 5, 0.72)]);
  try {
    const focused = () => panel.evaluate(() => document.activeElement.closest('.card')?.querySelector('.text').textContent ?? document.activeElement.textContent);
    const placeOf = (text) => panel.locator('.cell', { has: card(text) }).evaluate((cell) => cell.getBoundingClientRect().top);
    await panel.getByRole('button', { name: /^Possible matches \(40\)/ }).click();
    await card('Perhaps 39.').focus();
    for (let i = 0; i < 3; i++) await panel.keyboard.press('ArrowDown');
    await expect.poll(focused).toBe('Perhaps 36.');
    await settled();

    // With the keyboard: the next one takes its place and has the focus.
    const place = await placeOf('Perhaps 36.');
    await panel.keyboard.press(' ');
    await expect.poll(focused).toBe('Perhaps 35.');
    await settled();
    expect(Math.abs(await placeOf('Perhaps 35.') - place)).toBeLessThanOrEqual(1);
    expect(await listed()).toBe(6);
    await expect(panel.locator('.notice').last()).toContainText('The post by Ada Kim is a favourite now, so it moved to your list.');

    // With the mouse: the heart of the next one is under the pointer.
    const { x, y, width, height } = await card('Perhaps 38.').getByRole('button', { name: 'Favourite' }).boundingBox();
    const heart = { x: x + width / 2, y: y + height / 2 };
    for (const [text, next] of [['Perhaps 38.', 'Perhaps 37.'], ['Perhaps 37.', 'Perhaps 35.']]) {
      await panel.mouse.click(heart.x, heart.y);
      await expect.poll(focused, `after ${text}`).toBe(next);
      await settled();
      expect(await panel.evaluate(({ x: left, y: top }) => document.elementFromPoint(left, top).closest('.card')?.querySelector('.text').textContent, heart)).toBe(next);
    }
    expect(await listed()).toBe(8);

    // Taken back, it stands where it was, and whoever is in the list is there with it.
    await panel.keyboard.press('Control+z');
    await expect.poll(focused).toBe('Perhaps 37.');
    await expect(card('Perhaps 37.')).toContainText('Possible match for');
    await expect(card('Perhaps 37.')).toBeInViewport({ ratio: 0.9 });
    expect(await listed()).toBe(7);

    // The last one of the list: the one before it has its turn.
    await panel.keyboard.press('End');
    await expect.poll(focused).toBe('Perhaps 0.');
    await panel.keyboard.press(' ');
    await expect.poll(focused).toBe('Perhaps 1.');
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});

test('a picture grows under the pointer and with the focus, and goes away again', async () => {
  await open({}, [], [{ text: 'A post without a picture.' }, { text: 'A post with a picture.' }, { text: 'Another post.' }]);
  try {
    await panel.evaluate(async () => {
      const database = await new Promise((resolve) => { const opening = indexedDB.open('scrollcollector'); opening.onsuccess = () => resolve(opening.result); });
      const canvas = new OffscreenCanvas(480, 300);
      canvas.getContext('2d').fillRect(0, 0, 480, 300);
      const picture = await canvas.convertToBlob({ type: 'image/webp' });
      const transaction = database.transaction('previews', 'readwrite');
      transaction.objectStore('previews').put(picture, 2);
      await new Promise((resolve) => { transaction.oncomplete = resolve; });
      database.close();
    });
    // It was stored after its post: the worker names the post once more.
    await extension.worker.evaluate(() => chrome.runtime.sendMessage({ type: 'CHANGED', rows: [2] }));
    const picture = panel.getByRole('button', { name: 'Image from this post' });
    await expect(picture).toHaveCount(1);
    await expect(card('A post with a picture.').getByRole('button', { name: 'Image from this post' })).toBeVisible();
    const grown = panel.locator('.grown-picture');
    await expect(grown).toHaveCount(0);

    await picture.hover();
    await expect(grown).toBeVisible();
    const { width, x } = await grown.boundingBox();
    expect(width).toBeGreaterThan(200);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(420);
    await panel.mouse.move(5, 5);
    await expect(grown).toHaveCount(0);

    await card('A post with a picture.').getByRole('button', { name: 'More actions' }).focus();
    await panel.keyboard.press('Tab');
    await expect(picture).toBeFocused();
    await expect(grown).toBeVisible();
    await panel.keyboard.press('Escape');
    await expect(grown).toHaveCount(0);
    await expect(picture).toBeFocused();
    await panel.keyboard.press('Enter');
    await expect(grown).toBeVisible();
    await panel.keyboard.press('Tab');
    await expect(grown).toHaveCount(0);
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
});
