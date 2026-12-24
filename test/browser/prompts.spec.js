/** The Prompts page in a real browser: the keyboard, the numbers and their speed, sizes and colours. */
import { expect, test as base } from '@playwright/test';
import { BUDGETS } from '../../scripts/perf/budgets.mjs';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';
import { middle } from './helpers/speed.js';

const DESIGN = 'remote jobs for designers';
/** A name of one word, as long as a name can be. */
const LONG_WORD = 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(2).slice(0, 60);
const VISAS = 'news about visas and immigration rules for skilled workers, students and their families who want to move to Europe or Canada in the next two years, but not adverts of visa agencies';
/** Posts that match a prompt, the strongest first. */
const matches = (prompt, count) => Array.from({ length: count }, (_, i) => ({ text: `Match ${i} of “${prompt}”`, like: { prompt, cosine: 0.76 - i * 0.002 } }));
/** Posts that possibly match it, and do match when more matches are wanted. */
const possible = (prompt, count) => Array.from({ length: count }, (_, i) => ({ text: `Possible ${i} of “${prompt}”`, like: { prompt, cosine: 0.625 - i * 0.002 } }));

/** `open`: starts with these prompts and posts and shows the Prompts page. */
const test = base.extend({
  extension: async ({}, use) => {
    const extension = await startExtension({ viewport: { width: 360, height: 700 } });
    await use(extension);
    const { errors } = extension;
    await extension.stop();
    expect(errors).toEqual([]);
  },
  open: async ({ extension }, use) => {
    // Notes what the model is asked to read, and when it has answered.
    await extension.context.addInitScript(() => {
      if (!chrome.runtime) return; // the empty page every tab begins with
      const { sendMessage } = chrome.runtime;
      window.asked = [];
      chrome.runtime.sendMessage = async (message) => {
        const answer = await sendMessage.call(chrome.runtime, message);
        if (message.type === 'READ_PROMPT') window.asked.push({ text: message.text, answered: performance.now() });
        return answer;
      };
    });
    await use(async ({ prompts = [], posts = [] } = {}) => {
      const panel = await extension.openPanel();
      await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...prompts.map((prompt) => ({ type: 'add-prompt', prompt })));
      await seed(panel, posts);
      await expect(panel.locator('.tab-count')).toHaveText(/\d/);
      await panel.getByRole('tab', { name: 'Prompts' }).click();
      return panel;
    });
  }
});

const newPrompt = (panel) => panel.getByRole('form', { name: 'New prompt' }).getByRole('textbox', { name: 'What are you looking for?' });
const titles = (panel) => panel.locator('.prompts-list h3');

/** Presses Tab until this has the focus, as somebody without a mouse does. */
async function tabTo(panel, target, key = 'Tab') {
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await panel.keyboard.press(key);
  }
  throw new Error(`${target} cannot be reached with ${key}`);
}

test('prompts are added, reworded, moved, switched, removed and brought back with the keyboard alone', async ({ extension, open }) => {
  // As in Chrome 120 to 132, where an element that moves loses the focus.
  await extension.context.addInitScript(() => { delete Element.prototype.moveBefore; });
  const panel = await open();
  const button = (name) => panel.getByRole('button', { name, exact: true });
  await panel.keyboard.press('Tab');
  await expect(newPrompt(panel)).toBeFocused();
  for (const words of ['robots that clean', 'balcony gardens', 'night trains']) {
    await panel.keyboard.type(words);
    await panel.keyboard.press('Enter');
    await expect(titles(panel).first()).toHaveText(words);
    await expect(newPrompt(panel)).toBeFocused();
    await expect(newPrompt(panel)).toHaveValue('');
  }
  await expect(panel.getByText('Posts that match any of 3 prompts are collected.')).toBeVisible();

  await tabTo(panel, button('Edit “night trains”'));
  await panel.keyboard.press('Enter');
  const words = panel.getByRole('form', { name: 'Edit “night trains”' }).getByRole('textbox', { name: 'What are you looking for?' });
  await expect(words).toBeFocused();
  await panel.keyboard.press('End');
  await panel.keyboard.type(' in Europe');
  await panel.keyboard.press('Tab');
  await panel.keyboard.type('Sleepers');
  await panel.keyboard.press('Enter');
  await expect(button('Edit “Sleepers”')).toBeFocused();
  await expect(panel.locator('.prompt-text')).toHaveText('night trains in Europe');

  await tabTo(panel, button('Move “Sleepers” down'), 'Shift+Tab');
  await panel.keyboard.press('Enter');
  await expect(titles(panel)).toHaveText(['balcony gardens', 'Sleepers', 'robots that clean']);
  await expect(button('Move “Sleepers” down')).toBeFocused();
  await panel.keyboard.press('Enter');
  await expect(titles(panel)).toHaveText(['balcony gardens', 'robots that clean', 'Sleepers']);
  await expect(button('Move “Sleepers” down')).toBeFocused();

  await tabTo(panel, button('Move “robots that clean” up'), 'Shift+Tab');
  await panel.keyboard.press('Enter');
  await expect(titles(panel)).toHaveText(['robots that clean', 'balcony gardens', 'Sleepers']);
  await expect(button('Move “robots that clean” up')).toBeFocused();
  await expect(panel.getByText('“robots that clean” is now 1 of 3.')).toBeAttached();

  const collects = panel.getByRole('switch', { name: 'Collects: “Sleepers”' });
  await tabTo(panel, collects);
  await panel.keyboard.press('Space');
  await expect(collects).not.toBeChecked();
  await expect(collects).toBeFocused();

  await tabTo(panel, button('Remove “Sleepers”'));
  await panel.keyboard.press('Enter');
  await expect(titles(panel)).toHaveText(['robots that clean', 'balcony gardens']);
  await expect(button('Edit “balcony gardens”')).toBeFocused();
  await tabTo(panel, button('Undo'));
  await panel.keyboard.press('Enter');
  await expect(titles(panel)).toHaveText(['robots that clean', 'balcony gardens', 'Sleepers']);
  await expect(button('Edit “Sleepers”')).toBeFocused();
  await expect(collects).not.toBeChecked();
});

test('people know a prompt by its colour: it stays the same on every page when the list changes', async ({ extension, open }) => {
  const names = ['robots', 'gardens', 'trains'];
  const panel = await open({ prompts: names.map((text) => ({ id: text, text })), posts: names.flatMap((text) => matches(text, 1)) });
  /** The colour of the dot beside every prompt: in the list of prompts, above the posts, and on the cards. */
  const colours = async () => {
    const dots = {};
    for (const [page, places] of [['Prompts', ['.prompt-title']], ['Posts', ['.pill', '.chip']]]) {
      await panel.getByRole('tab', { name: page }).click();
      for (const place of places) dots[place] = await panel.locator(`${place}:has(.prompt-dot)`).evaluateAll((all) => Object.fromEntries(all.map((element) => [element.textContent.replace(/\d+$/, ''), getComputedStyle(element.querySelector('.prompt-dot')).backgroundColor])));
    }
    await panel.getByRole('tab', { name: 'Prompts' }).click();
    return dots;
  };
  const before = await colours();
  expect(new Set(Object.values(before['.prompt-title'])).size).toBe(3);
  for (const place of ['.pill', '.chip']) expect(before[place], place).toEqual(before['.prompt-title']);

  await panel.getByRole('button', { name: 'Move “trains” up' }).click();
  await expect(titles(panel)).toHaveText(['robots', 'trains', 'gardens']);
  expect(await colours()).toEqual(before);

  await panel.getByRole('button', { name: 'Remove “robots”' }).click();
  await expect(titles(panel)).toHaveText(['trains', 'gardens']);
  const { robots, ...others } = before['.prompt-title'];
  expect(await colours()).toEqual({ '.prompt-title': others, '.pill': others, '.chip': others });
  await panel.getByRole('button', { name: 'Undo' }).click();
  await expect(titles(panel)).toHaveText(['robots', 'trains', 'gardens']);
  expect(await colours()).toEqual(before);

  // A new prompt stands first and takes no colour away.
  await extension.change(panel, { type: 'add-prompt', prompt: { id: 'bread', text: 'bread' }, at: 0 });
  await expect(titles(panel)).toHaveText(['bread', 'robots', 'trains', 'gardens']);
  const { bread, ...older } = (await colours())['.prompt-title'];
  expect(older).toEqual(before['.prompt-title']);
  expect(Object.values(older)).not.toContain(bread);
});

test('the numbers tell what words find before they are saved, and stay true after', async ({ open }) => {
  const panel = await open({ prompts: [{ id: 'visas', text: VISAS }], posts: [...manyPosts(60), ...matches(DESIGN, 14), ...possible(DESIGN, 9), ...matches(VISAS, 5)] });
  await expect(panel.getByRole('button', { name: /^5 posts match\. Open the posts of “news about visas/ })).toBeVisible();
  await newPrompt(panel).pressSequentially(DESIGN, { delay: 15 });
  await expect(panel.getByText('14 of your 88 posts match, 9 more possibly')).toBeVisible();
  await expect(panel.getByRole('list', { name: 'The strongest of them' }).getByRole('listitem')).toHaveText([0, 1, 2].map((i) => `Match ${i} of “${DESIGN}”`));
  const asked = await panel.evaluate(() => window.asked.map(({ text }) => text));
  expect(asked.at(-1)).toBe(DESIGN);
  expect(asked.length, 'questions, where a slow computer may pause between two keys').toBeLessThan(DESIGN.length / 3);
  await panel.getByRole('button', { name: 'Add prompt' }).click();
  await expect(panel.getByRole('button', { name: `14 posts match, 9 more possibly. Open the posts of “${DESIGN}”` })).toBeVisible();

  // Four of the other posts are favourites, which are always listed.
  for (const [choice, value] of [['Fewer matches', 14 + 5 + 4], ['More matches', 14 + 9 + 5 + 4], ['Balanced', 14 + 5 + 4]]) {
    const radio = panel.getByRole('radio', { name: choice });
    await expect(radio).toHaveAccessibleName(`${choice} ${value} posts`);
    await panel.getByText(choice, { exact: true }).click();
    await expect(radio).toBeChecked();
    await expect(panel.locator('.tab-count')).toHaveText(String(value));
  }

  await panel.getByRole('button', { name: /^14 posts match/ }).click();
  await expect(panel.getByRole('tab', { name: 'Posts' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('tab', { name: 'Posts' })).toBeFocused();
});

test('half-written words are there again after another page and after the panel was closed', async ({ extension, open }) => {
  const panel = await open({ prompts: [{ id: 'design', text: DESIGN }] });
  await newPrompt(panel).fill('  trains,\nbut not model trains ');
  await panel.getByRole('button', { name: `Edit “${DESIGN}”` }).click();
  await panel.keyboard.type(' and artists');
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  const words = [newPrompt(panel), panel.getByRole('form', { name: `Edit “${DESIGN}”` }).getByRole('textbox', { name: 'What are you looking for?' })];
  await expect(words[0]).toHaveValue('  trains,\nbut not model trains ');
  await expect(words[1]).toHaveValue(/and artists/);
  await panel.close();

  const again = await extension.openPanel();
  await again.getByRole('tab', { name: 'Prompts' }).click();
  await expect(newPrompt(again)).toHaveValue('  trains,\nbut not model trains ');
  await expect(again.getByRole('form', { name: `Edit “${DESIGN}”` }).getByRole('textbox', { name: 'What are you looking for?' })).toHaveValue(/and artists/);
  await again.getByRole('button', { name: 'Add prompt' }).click();
  await expect(titles(again)).toHaveText(['trains, but not model trains']);
});

// A tester wrote prompts in German, French and Hindi, found next to nothing, and was not told why.
test('a prompt in another language says that the model reads English best, an English one with a foreign name does not', async ({ extension, open }) => {
  const foreign = ['einfache Rezepte für die ganze Familie', 'offres d’emploi pour les ingénieurs logiciels', 'receitas de bacalhau', 'Recettes de poulet', 'घर से काम', 'remote работа'];
  const english = ['restaurants in München', 'Bundesliga results', 'jobs at Deutsche Bahn', 'remote jobs', 'news about Ursula von der Leyen', 'pierogi recipe', 'how to make tiramisu', 'nurse internship', 'Champions League final'];
  const panel = await open({ prompts: [...english, ...foreign].map((text) => ({ id: text, text })), posts: manyPosts(12) });
  const noted = panel.locator('.prompts-list > li').filter({ hasText: 'The model reads English best. In other languages it finds few matches.' }).locator('h3');
  await expect(noted).toHaveText(foreign);
  await panel.waitForTimeout(300); // time in which another one would get it
  await expect(noted).toHaveText(foreign);

  const note = panel.getByText('The model on your computer reads English best. In other languages it finds few matches, often only possible ones. For English posts, write the prompt in English.');
  await newPrompt(panel).fill('Tipps für den Garten');
  await expect(note).toBeVisible();
  await newPrompt(panel).fill('gardens in München');
  await expect(note).toHaveCount(0);
  await expect(panel.getByText(/of your 12 posts match/)).toBeVisible();
});

test('words such as “but not” get a hint that leads to the ignore lists, and the draft is still there afterwards', async ({ open }) => {
  const panel = await open();
  await newPrompt(panel).fill('remote jobs but not in sales');
  await expect(panel.getByText('The model also looks for what comes after “but not”. To keep something out, use the ignore lists in Settings.')).toBeVisible();
  await panel.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'ignore lists in Settings' })).toBeFocused();
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('tab', { name: 'Settings', selected: true })).toBeFocused();
  await expect(panel.getByRole('heading', { name: 'Ignored' })).toBeVisible();
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  await expect(newPrompt(panel)).toHaveValue('remote jobs but not in sales');

  const hint = panel.getByText('The model also looks for what comes after “no”.');
  await newPrompt(panel).fill('remote jobs no sales');
  await expect(hint).toBeVisible();
  // In Portuguese it is “in the”.
  await newPrompt(panel).fill('Segurança no trabalho');
  await expect(hint).toHaveCount(0);
  await panel.waitForTimeout(300); // time in which it would come back
  await expect(hint).toHaveCount(0);
});

test('the dot of a prompt stands beside the first line of its name, also when that is one long word', async ({ open }) => {
  const panel = await open({ prompts: [{ id: 'name', name: LONG_WORD, text: 'lungs' }, { id: 'words', text: LONG_WORD.toLowerCase() }], posts: matches('lungs', 1) });
  /** Dots that do not stand to the left of the first line of the words beside them, at its height. @param {string} place */
  const apart = (place) => panel.locator(`${place}:has(.prompt-dot)`).evaluateAll((all) => all.map((element) => {
    const dot = element.querySelector('.prompt-dot').getBoundingClientRect();
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    const range = document.createRange();
    range.selectNodeContents(words);
    const [line] = range.getClientRects();
    const middle = (dot.top + dot.bottom) / 2;
    return dot.width === 6 && dot.right <= line.left && line.left - dot.right < 10 && middle > line.top && middle < line.bottom ? '' : `${words.textContent}: ${JSON.stringify([dot, line])}`;
  }));
  for (const width of [320, 360, 420, 900]) {
    await panel.setViewportSize({ width, height: 700 });
    for (const [page, place, count] of [['Prompts', '.prompt-title', 2], ['Posts', '.pill', 2], ['Posts', '.chip', 1]]) {
      await panel.getByRole('tab', { name: page }).click();
      await expect(panel.locator(`${place}:has(.prompt-dot)`)).toHaveCount(count);
      expect(await apart(place), `${place}, ${width} px`).toEqual(Array(count).fill(''));
    }
  }
});

test('with 10,000 posts the numbers are there within 150 ms after the answer of the model', async ({ open }) => {
  const panel = await open({ prompts: ['gardening', 'open source databases', 'climate policy', 'marathon training', 'jazz concerts'].map((text) => ({ id: text, text })), posts: [...manyPosts(9_950), ...matches(DESIGN, 50)] });
  const times = [];
  for (const words of ['jobs for designers', 'design work from home', 'illustration', 'a job in a small team', DESIGN]) {
    await newPrompt(panel).fill('');
    await expect(panel.locator('.prompt-found')).toHaveCount(0);
    await newPrompt(panel).fill(words);
    times.push(await panel.evaluate(async (text) => {
      while (!/of your 10,000 posts/.test(document.querySelector('.prompt-found')?.textContent ?? '')) await new Promise(requestAnimationFrame);
      return performance.now() - window.asked.findLast((request) => request.text === text).answered;
    }, words));
  }
  await expect(panel.locator('.prompt-found')).toHaveText('50 of your 10,000 posts match');
  console.log(`numbers for 10,000 posts and 5 prompts after ${times.map(Math.round).join(', ')} ms`);
  expect(middle(times)).toBeLessThan(BUDGETS.changedPrompt);
});

test('the first start and the Prompts page fit and can be read from 320 to 1400 px, in light and dark', async ({ extension }) => {
  const panel = await extension.openPanel();
  await panel.getByRole('button', { name: 'Start collecting' }).click();
  await expect(panel.getByText('Write what you are looking for.')).toBeVisible();
  await checkLooks(panel, 15);

  await extension.change(panel, { type: 'set', name: 'hasStarted', value: true },
    ...[{ id: 'visas', text: VISAS }, { id: 'word', name: LONG_WORD, text: DESIGN }, { id: 'edited', name: 'Trains', text: 'night trains' }, { id: 'foreign', text: 'einfache Rezepte für die ganze Familie' }, { id: 'garden', text: 'Tipps für den Garten' }].map((prompt) => ({ type: 'add-prompt', prompt })),
    { type: 'edit-prompt', id: 'edited', enabled: false });
  await seed(panel, [...manyPosts(20), ...matches(DESIGN, 14), ...possible(DESIGN, 9)]);
  await panel.getByRole('tab', { name: 'Prompts' }).click();
  await newPrompt(panel).fill(DESIGN.toUpperCase());
  await panel.getByRole('button', { name: 'Add prompt' }).click();
  await expect(panel.locator('.prompt-refusal').first()).toHaveText('You already have a prompt with these words.');
  for (const words of ['Pneumono', 'news about visas', 'Tipps']) await panel.getByRole('button', { name: new RegExp(`^Edit “${words}`) }).click();
  await expect(panel.getByText('14 of your 43 posts match, 9 more possibly')).toBeVisible();
  for (const words of [/^The model also looks for what comes after “but not”/, /^The model on your computer reads English best/, /^The model reads English best/]) await expect(panel.getByText(words)).toBeVisible();
  await checkLooks(panel, 50);
});

/**
 * Nothing sticks out of the window, and every text has a contrast of at least 4.5 to 1 (docs/DESIGN.md P-1).
 * @param {import('@playwright/test').Page} panel
 * @param {number} least   how many texts there are at least
 */
async function checkLooks(panel, least) {
  for (const theme of ['light', 'dark']) {
    await panel.emulateMedia({ colorScheme: /** @type {'light'|'dark'} */ (theme) });
    await expect(panel.locator('html')).toHaveAttribute('data-theme', theme);
    // 180 is a panel of 360 at twice the size.
    for (const width of [180, 320, 360, 560, 739, 740, 1400]) {
      await panel.setViewportSize({ width, height: 700 });
      const { outside, weak, measured } = await panel.evaluate(() => {
        const shown = [...document.querySelectorAll('.page:not([hidden]) *')].filter((element) => element.getClientRects().length && getComputedStyle(element).visibility === 'visible' && !element.closest('.visually-hidden'));
        const outside = shown.filter((element) => {
          const { left, right } = element.getBoundingClientRect();
          return left < 0 || right > document.documentElement.clientWidth;
        });

        const canvas = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        /** How bright a colour is on top of others, the lowest first. @param {string[]} layers */
        const brightness = (layers) => {
          for (const layer of layers) Object.assign(canvas, { fillStyle: layer }).fillRect(0, 0, 1, 1);
          const [red, green, blue] = [...canvas.getImageData(0, 0, 1, 1).data].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        };
        /** @param {Element} element @param {string} colour */
        const contrast = (element, colour) => {
          const grounds = [];
          for (let at = /** @type {Element|null} */ (element); at; at = at.parentElement) {
            const { backgroundColor, opacity } = getComputedStyle(at);
            if (opacity !== '1') return 0; // no text is ever faded
            grounds.unshift(backgroundColor);
          }
          const [text, ground] = [brightness([...grounds, colour]), brightness(grounds)];
          return (Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05);
        };
        const texts = shown.flatMap((element) => {
          const { color } = getComputedStyle(element);
          if (element.matches('input:not([type=radio]), textarea')) return [{ element, color }, { element, color: getComputedStyle(element, '::placeholder').color }];
          return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) ? [{ element, color }] : [];
        });
        const weak = texts.map(({ element, color }) => ({ text: element.textContent?.slice(0, 40), contrast: contrast(element, color) })).filter((text) => text.contrast < 4.5);
        return { outside: outside.map((element) => element.outerHTML.slice(0, 120)), weak, measured: texts.length };
      });
      expect({ outside, weak }, `${width} px, ${theme}`).toEqual({ outside: [], weak: [] });
      expect(measured).toBeGreaterThan(least);
    }
  }
}
