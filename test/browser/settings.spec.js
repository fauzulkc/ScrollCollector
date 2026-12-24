/** The Settings page in a real browser: what Chrome is asked for, the focus, the keyboard, sizes and colours. */
import { expect, test as base } from '@playwright/test';
import { TOPICS } from '../../lib/matching/topics.js';
import { openAIAnswers, startMockService } from '../helpers/mock-services.js';
import { startExtension } from './helpers/extension.js';
import { manyPosts, seed } from './helpers/seed.js';

const KEY = 'invented-key-for-tests-only-WXYZ';
const LONG_HOST = 'a-very-long-name-that-somebody-really-has-given.to-their.forum.example.org';

/**
 * `panel`: the open Settings page. Nobody can answer Chrome's question in a test, so the page's chrome.permissions is
 * replaced: `chromeAsked` holds what a person would have been asked, and whether that was inside a click or a key press.
 */
const test = base.extend({
  /** Other pages Chrome lets the extension reach (helpers/extension.js). */
  allow: [/** @type {string[]} */ ([]), { option: true }],
  extension: async ({ allow }, use) => {
    const extension = await startExtension({ allow });
    await use(extension);
    const { errors } = extension;
    await extension.stop();
    expect(errors).toEqual([]);
  },
  panel: async ({ extension }, use) => {
    const panel = await extension.context.newPage();
    await panel.addInitScript(() => {
      const allowed = new Set();
      const answer = async () => {
        // As the worker does when a person allows something or takes it back.
        await chrome.runtime.sendMessage({ type: 'CHANGE_SETTINGS', change: { type: 'set', name: 'hasStarted', value: true } });
        return true;
      };
      const { contains } = chrome.permissions;
      Object.assign(window, { chromeSays: true, chromeAsked: [], givenBack: [], heard: [] });
      Object.assign(chrome.permissions, {
        request: ({ origins }) => {
          window.chromeAsked.push({ origins, inClick: navigator.userActivation.isActive });
          if (!window.chromeSays) return Promise.resolve(false);
          origins.forEach((origin) => allowed.add(origin));
          return answer();
        },
        remove: ({ origins }) => {
          window.givenBack.push(origins);
          origins.forEach((origin) => allowed.delete(origin));
          return answer();
        },
        contains: async ({ origins }) => origins.every((origin) => allowed.has(origin)) || contains.call(chrome.permissions, { origins })
      });
      chrome.runtime.onMessage.addListener((message) => { window.heard.push(message); });
    });
    await panel.goto(`${extension.root}panel.html`);
    await extension.change(panel, { type: 'set', name: 'hasStarted', value: true });
    await panel.getByRole('tab', { name: 'Settings' }).click();
    await use(panel);
  }
});

const pages = (host) => [`https://${host}/*`, `https://*.${host}/*`, `http://${host}/*`, `http://*.${host}/*`];
const read = (panel, name) => panel.evaluate((key) => window[key], name);
const section = (panel, title) => panel.locator('.settings-section', { has: panel.getByRole('heading', { name: title, exact: true, level: 2 }) });
/** Opens every part that is closed. */
const unfoldAll = (panel) => panel.evaluate(() => document.querySelectorAll('.fold-button[aria-expanded="false"]').forEach((button) => button.click()));
/** Something of everything: added sites with and without posts, entries on every list, a cloud service, 300 posts. */
async function fill(extension, panel) {
  await extension.change(panel,
    ...['example.com', LONG_HOST].map((host) => ({ type: 'set-site', host, enabled: true })),
    ...['Omar Diaz', 'Mei Tanaka', 'Somebody with a very long name that goes on and on'].map((value) => ({ type: 'ignore', list: 'authors', value })),
    { type: 'ignore', list: 'words', value: 'conference' }, { type: 'ignore', list: 'sites', value: 'medium.com' }, { type: 'ignore', list: 'topics', value: 't3' },
    { type: 'ignore', list: 'links', value: `https://www.example.com/${'a-long-path/'.repeat(12)}` },
    { type: 'show-topic', topic: 't7', shown: false }, { type: 'set-second-opinion', value: { cloud: 'openai' } }
  );
  await seed(panel, manyPosts(300));
  await panel.getByRole('tab', { name: 'Settings' }).click();
}

test('a site is added with the keyboard alone, after Chrome was asked for exactly this site', async ({ panel }) => {
  const box = panel.getByRole('textbox', { name: 'Add a site' });
  await box.focus();
  await panel.keyboard.type('https://www.Example.com/forum?page=2');
  await panel.keyboard.press('Enter');
  await expect(panel.getByText('example.com was added to your sites.')).toBeVisible();
  expect(await read(panel, 'chromeAsked')).toEqual([{ origins: pages('example.com'), inClick: true }]);
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await expect(panel.getByRole('switch', { name: 'example.com' })).toBeChecked();

  await panel.keyboard.type('www.example.com');
  await panel.keyboard.press('Enter');
  await expect(panel.getByText('example.com is on the list already.')).toBeVisible();
  await expect(box).toHaveValue('www.example.com');

  await panel.getByRole('button', { name: 'Remove example.com' }).press('Enter');
  await expect(panel.getByText('example.com was removed from the list.')).toBeVisible();
  expect(await read(panel, 'givenBack')).toEqual([pages('example.com')]);
  await expect(box).toBeFocused();
});

test('a site without access says so, and Allow asks Chrome inside the click', async ({ extension, panel }) => {
  await extension.change(panel, { type: 'set-site', host: 'example.com', enabled: true });
  await expect(panel.getByText('Chrome does not let ScrollCollector read this site.')).toBeVisible();
  await panel.getByRole('button', { name: 'Allow example.com' }).click();
  await expect(panel.getByText('Chrome does not let ScrollCollector read this site.')).toBeHidden();
  expect(await read(panel, 'chromeAsked')).toEqual([{ origins: pages('example.com'), inClick: true }]);
});

test('every website is read only after two questions', async ({ panel }) => {
  const everything = panel.getByRole('switch', { name: 'Every website' });
  await everything.click();
  const question = panel.getByRole('dialog', { name: 'Read every website?' });
  await expect(question).toContainText('your bank, your mail');
  await panel.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(everything).toBeFocused();
  await expect(everything).not.toBeChecked();
  expect(await read(panel, 'chromeAsked')).toEqual([]);

  await everything.press('Space');
  await question.getByRole('button', { name: 'Read every website' }).click();
  await expect(everything).toBeChecked();
  expect(await read(panel, 'chromeAsked')).toEqual([{ origins: ['https://*/*', 'http://*/*'], inClick: true }]);
});

test('a service is chosen with the keyboard, and its key is never seen again', async ({ extension, panel }) => {
  const logged = [];
  panel.on('console', (message) => logged.push(message.text()));
  extension.worker.on('console', (message) => logged.push(message.text()));

  await panel.getByRole('button', { name: 'Cloud service: None' }).press('Enter');
  await panel.keyboard.press('o');
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Cloud service: OpenAI' })).toBeFocused();
  expect(await read(panel, 'chromeAsked')).toEqual([{ origins: ['https://api.openai.com/*'], inClick: true }]);

  const box = panel.getByRole('textbox', { name: 'OpenAI key' });
  await expect(box).toHaveAttribute('type', 'password');
  await box.fill(KEY);
  await box.press('Enter');
  await expect(panel.getByText('A key for OpenAI is saved; it ends in WXYZ.')).toBeVisible();
  await expect(box).toHaveValue('');
  await unfoldAll(panel);

  const places = await panel.evaluate(async () => ({
    page: document.documentElement.outerHTML + [...document.querySelectorAll('input')].map((input) => input.value),
    messages: JSON.stringify(window.heard),
    settings: JSON.stringify((await chrome.storage.local.get('settings')).settings),
    answers: JSON.stringify([await chrome.runtime.sendMessage({ type: 'GET_STATUS' })])
  }));
  for (const [place, text] of Object.entries({ ...places, logged: logged.join() })) expect(text.includes(KEY), place).toBe(false);
  expect(places.messages).toContain('WXYZ');

  await panel.getByRole('button', { name: 'Remove the OpenAI key' }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(panel.getByText('Nothing is sent, because there is no key for OpenAI.')).toBeVisible();
  await expect(box).toBeFocused();
});

test.describe('with an invented service on this computer', () => {
  test.use({ allow: ['http://127.0.0.1/*'] });

  test('a test says once why it failed, and what worked before is forgotten', async ({ extension, panel }) => {
    const service = await startMockService();
    try {
      await extension.change(panel, { type: 'set-second-opinion', value: { cloud: 'openai', perDay: 4, openai: { address: `${service.address}/v1`, model: 'small-model' } } });
      const box = panel.getByRole('textbox', { name: 'OpenAI key' });
      await box.fill(KEY);
      await box.press('Enter');
      const opinions = section(panel, 'Second opinions');
      const tryOut = async (reply) => {
        service.reply = () => reply;
        await panel.getByRole('button', { name: 'Test OpenAI' }).click();
      };
      const refusals = async () => (await opinions.innerText()).split('OpenAI refused the key.').length - 1;

      await tryOut(openAIAnswers('yes'));
      await expect(opinions).toContainText('It works. OpenAI answered in');
      await expect(opinions).toContainText('1 question asked today, tests included.');

      await tryOut({ status: 401 });
      await expect(opinions).toContainText('The last question was not answered. OpenAI refused the key. Enter a new one.');
      await expect(opinions).toContainText('The test failed.');
      await expect(opinions).not.toContainText('It works.');
      expect(await refusals()).toBe(1);

      await tryOut(openAIAnswers('no'));
      await expect(opinions).toContainText('Ready. OpenAI is asked about new possible matches.');
      await expect(opinions).toContainText('It works.');
      expect(await refusals()).toBe(0);

      // The last question of the day: only the result can say that it failed.
      await tryOut({ status: 401 });
      await expect(opinions).toContainText('Nothing more is sent today: the 4 questions are used up. Possible matches collected until tomorrow are not asked about later either.');
      await expect(opinions).toContainText('4 questions asked today, tests included.');
      expect(await refusals()).toBe(1);
      expect(service.requests).toHaveLength(4);
    } finally {
      await service.close();
    }
  });
});

test('the colours are chosen here or in the header, and can follow the system again', async ({ panel }) => {
  const colours = (chosen) => panel.getByRole('button', { name: `Colours: ${chosen}` });
  const isDark = (dark) => expect(panel.locator('body')).toHaveCSS('background-color', dark ? 'rgb(9, 9, 11)' : 'rgb(250, 250, 250)');
  await panel.emulateMedia({ colorScheme: 'dark' });
  await isDark(true);

  await colours('Like the system').press('Enter');
  await expect(panel.getByRole('menuitemradio', { name: 'Like the system' })).toBeFocused();
  await panel.keyboard.press('ArrowDown');
  await panel.keyboard.press('Enter');
  await expect(colours('Light')).toBeFocused();
  await isDark(false);

  await panel.getByRole('button', { name: 'Use dark colours' }).click();
  await expect(colours('Dark')).toBeVisible();
  await isDark(true);
  await panel.emulateMedia({ colorScheme: 'light' });
  await isDark(true); // chosen, whatever the system does

  await colours('Dark').press('Space');
  await expect(panel.getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();
  await panel.keyboard.press('Home');
  await panel.keyboard.press('Enter');
  await expect(colours('Like the system')).toBeFocused();
  await isDark(false);
  await panel.emulateMedia({ colorScheme: 'dark' });
  await isDark(true);
  await panel.reload();
  await panel.emulateMedia({ colorScheme: 'light' });
  await isDark(false);
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await expect(colours('Like the system')).toBeVisible();
});

test('entries of the ignore lists are added and removed with the keyboard, and the focus stays there', async ({ extension, panel }) => {
  await fill(extension, panel);
  await panel.getByRole('button', { name: 'Words' }).press('Enter');
  const box = panel.getByRole('textbox', { name: 'Ignore a word or phrase' });
  await panel.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await panel.keyboard.type('bread');
  await panel.keyboard.press('Enter');
  await expect(panel.getByText(/^Ignoring “bread”. \d+ posts are hidden by that.$/)).toBeVisible();
  await expect(box).toBeFocused();

  await panel.keyboard.press('Tab');
  await panel.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Stop ignoring bread' })).toBeFocused();
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Stop ignoring conference' })).toBeFocused();
  await panel.keyboard.press('Space');
  await expect(panel.getByRole('button', { name: 'Stop ignoring conference' })).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Add', exact: true }).nth(1)).toBeFocused();
});

test('everything is erased only after a question that names what goes, and the prompts stay', async ({ extension, panel }) => {
  await extension.change(panel, { type: 'add-prompt', prompt: { id: 'p', text: 'gardens in small towns' } });
  await seed(panel, manyPosts(40));
  await panel.getByRole('tab', { name: 'Settings' }).click();
  const data = section(panel, 'Your data');
  await expect(data).toContainText(/40 posts of at most 10,000, about [\d.]+ MB on this computer/);
  await data.getByRole('button', { name: 'Erase everything' }).click();
  const question = panel.getByRole('dialog', { name: 'Erase 40 posts?' });
  await expect(question).toContainText('Your 3 favourites are among them.');
  await question.getByRole('button', { name: 'Erase everything' }).click();
  await expect(panel.getByText('All posts were erased.')).toBeVisible();
  await expect(data).toContainText('0 posts of at most 10,000');
  await expect(data.getByRole('button', { name: 'Erase everything' })).toBeFocused();
  expect((await panel.evaluate(() => chrome.storage.local.get('settings'))).settings.prompts).toHaveLength(1);
});

test('500 ignored words stay usable', async ({ extension, panel }) => {
  await panel.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ignored.words = Array.from({ length: 500 }, (_, i) => `word number ${i}`);
    await chrome.storage.local.set({ settings });
  });
  await panel.reload();
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await unfoldAll(panel);
  await expect(panel.getByRole('button', { name: 'Show more of 500 entries' })).toBeVisible();
  expect(await panel.evaluate(() => document.querySelectorAll('*').length)).toBeLessThan(3000);
  await panel.getByRole('textbox', { name: 'Ignore a word or phrase' }).fill('number 7');
  await expect(panel.getByRole('button', { name: /^Stop ignoring word number 7/ })).toHaveCount(11);
  await expect(panel.getByRole('button', { name: 'Stop ignoring word number 499' })).toBeHidden();
});

test('from 320 to 1400 px nothing sticks out, and a wide panel has two columns', async ({ extension, panel }) => {
  await fill(extension, panel);
  await unfoldAll(panel);
  for (const width of [320, 360, 420, 560, 739, 740, 1000, 1400]) {
    await panel.setViewportSize({ width, height: 900 });
    const found = await panel.evaluate(() => {
      const [left, right] = [...document.querySelectorAll('.settings > div')].map((column) => column.getBoundingClientRect());
      const outside = [...document.querySelectorAll('.settings *')].filter((element) => {
        const { left: from, right: to } = element.getBoundingClientRect();
        return element.getClientRects().length > 0 && (from < 0 || to > document.documentElement.clientWidth);
      });
      // A text that is wider than its box would be cut off or lie over its neighbour.
      const cut = [...document.querySelectorAll('.settings :is(p, span, label, button, dt, dd, h2, h3)')].filter((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline');
      const describe = (/** @type {Element} */ element) => `${element.className || element.tagName}: ${element.textContent?.slice(0, 40)}`;
      return { outside: outside.map(describe), cut: cut.map(describe), columns: right.left >= left.right ? 2 : 1 };
    });
    expect(found, `${width} px`).toEqual({ outside: [], cut: [], columns: width >= 740 ? 2 : 1 });
  }
});

test('every control has a name, and those that remove something name it', async ({ extension, panel }) => {
  await fill(extension, panel);
  await unfoldAll(panel);
  const controls = await panel.locator('.settings').ariaSnapshot();
  expect(controls).not.toMatch(/- (button|switch|textbox|link|progressbar)(:|$| \[)/m);
  expect(controls.match(/- switch "/g)?.length).toBeGreaterThan(35);
  for (const name of ['Remove example.com', 'Stop ignoring Omar Diaz', 'Stop ignoring conference', 'Stop ignoring medium.com', 'Stop ignoring Politics']) expect(controls).toContain(`button "${name}"`);
  const headings = await panel.locator('.settings').getByRole('heading', { level: 2 }).allTextContents();
  expect(headings.map((heading) => heading.replace(/(Topic labels|Keyboard).*/, '$1'))).toEqual(['Sites', 'What is collected', 'Ignored', 'Topic labels', 'Second opinions', 'Your data', 'Appearance', 'Keyboard', 'About']);
});

test('all text has a contrast of at least 4.5 to 1, in light and dark', async ({ extension, panel }) => {
  await fill(extension, panel);
  await unfoldAll(panel);
  await panel.getByRole('textbox', { name: 'Ignore a link' }).fill('reddit');
  await panel.getByRole('textbox', { name: 'Ignore a link' }).press('Enter');
  await panel.getByRole('textbox', { name: 'Ignore an author' }).fill('Jane Example');
  await panel.getByRole('textbox', { name: 'Ignore an author' }).press('Enter');
  await expect(panel.getByText('This is not a link.')).toBeVisible();
  await extension.change(panel, ...TOPICS.map(({ id }) => ({ type: 'show-topic', topic: id, shown: false })));
  await expect(panel.getByRole('button', { name: 'Ignore a topic' })).toBeDisabled(); // nothing is left to choose: this text is measured too
  for (const theme of ['light', 'dark']) {
    await extension.change(panel, { type: 'set', name: 'theme', value: theme });
    await expect(panel.locator('html')).toHaveAttribute('data-theme', theme);
    const { weak, measured } = await panel.evaluate(() => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      /** Red, green, blue as they are seen: what is transparent shows the colours below. @param {string[]} layers the lowest first */
      const mix = (layers) => {
        for (const layer of layers) Object.assign(canvas, { fillStyle: layer }).fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const luminance = (/** @type {number[]} */ colour) => {
        const [red, green, blue] = colour.map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      const contrast = (/** @type {Element} */ element, /** @type {string} */ colour) => {
        const layers = ['#fff'];
        const grounds = [];
        for (let at = /** @type {Element|null} */ (element); at; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor);
        const [text, ground] = [mix([...layers, ...grounds, colour]), mix([...layers, ...grounds])].map(luminance);
        return (Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05);
      };
      const texts = [...document.querySelectorAll('.settings *')].filter((element) => element.getClientRects().length && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())).map((element) => ({ element, colour: getComputedStyle(element).color }));
      const boxes = [...document.querySelectorAll('.settings input')].filter((element) => element.getClientRects().length).flatMap((element) => [{ element, colour: getComputedStyle(element).color }, { element, colour: getComputedStyle(element, '::placeholder').color }]);
      const all = [...texts, ...boxes].map(({ element, colour }) => ({ text: element.textContent?.slice(0, 50) || element.getAttribute('placeholder'), contrast: Math.round(contrast(element, colour) * 100) / 100 }));
      return { weak: all.filter((one) => one.contrast < 4.5), measured: all.length };
    });
    expect(weak, theme).toEqual([]);
    expect(measured).toBeGreaterThan(100);
  }
});
