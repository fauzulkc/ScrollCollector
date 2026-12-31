/**
 * A page cannot tell that the extension is there, nor switch it off (content/main.js, content/linkedin-bridge.js). The
 * pages here try what a script can try: they listen to every name of an event they can think of and send it, and they
 * put functions of their own in the place of the browser's.
 */
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { startExtension } from './helpers/extension.js';
import { recordMessages, servePages, startCollecting } from './helpers/pages.js';

const ADDRESS = 'https://www.linkedin.com/feed/';
const FEED = fs.readFileSync(`${import.meta.dirname}/../fixtures/pages/linkedin.html`, 'utf8');
/** What a reader of the sources could try: every text in the scripts that run in a page. */
const NAMES = [...new Set(['main.js', 'watcher.js', 'linkedin-bridge.js', 'linkedin-page.js', 'linkedin-name.js', 'sites/linkedin.js']
  .map((file) => `${import.meta.dirname}/../../content/${file}`).filter((file) => fs.existsSync(file))
  .flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/'([^'\n]+)'/g)].map(([, text]) => text)))]
  .concat(['which-post', 'this-post', 'new-copy', 'ping', 'stop'].map((name) => `scrollcollector:${name}`))
  .filter((name) => !/^(?:beforeinput|blur|click|contenteditable|focus|focusin|input|pageshow|currententrychange|pointerover|visibilitychange)$/.test(name));

/** Runs first of all scripts of the page, and says in `heard` what it has noticed. @param {string[]} names */
function listen(names) {
  const heard = /** @type {Record<string, number>} */ (window.heard = {});
  const note = (/** @type {string} */ what) => { heard[what] = (heard[what] ?? 0) + 1; };
  const own = new WeakSet();
  for (const target of [window, document]) {
    for (const name of names) target.addEventListener(name, (event) => own.has(event) || note(`"${name}" with ${JSON.stringify(event.detail)}`), true);
  }
  addEventListener('error', ({ filename, message }) => note(`an error in "${filename}": ${message}`));
  window.send = () => {
    for (const target of [window, document, document.documentElement, ...document.querySelectorAll('[role="listitem"]')]) {
      for (const name of names) {
        for (const detail of [undefined, name, 'urn:li:activity:7000000000000000001']) {
          const event = new CustomEvent(name, { bubbles: true, composed: true, cancelable: true, detail });
          own.add(event);
          target.dispatchEvent(event);
        }
      }
    }
  };
  setInterval(window.send, 300);
}

/** Every function of the browser that a script may call without a thought now says which extension has called it. */
function replaceFunctions() {
  const { heard } = window;
  const { apply, construct } = Reflect;
  const { exec } = RegExp.prototype;
  const { defineProperty, getOwnPropertyDescriptor } = Object;
  const note = (what) => {
    if (apply(exec, /chrome-extension:/, [new Error().stack])) heard[`the extension uses ${what}`] = 1;
  };
  const replace = (holder, ...names) => {
    for (const name of names) {
      const before = getOwnPropertyDescriptor(holder, name);
      const through = (method) => method && function (...values) {
        note(String(name));
        return new.target ? construct(method, values, new.target) : apply(method, this, values);
      };
      defineProperty(holder, name, before.get ? { ...before, get: through(before.get) } : { ...before, value: Object.assign(through(before.value), { prototype: before.value.prototype }) });
    }
  };
  replace(EventTarget.prototype, 'addEventListener', 'removeEventListener', 'dispatchEvent');
  replace(Event.prototype, 'target', 'type');
  replace(CustomEvent.prototype, 'detail');
  replace(Element.prototype, 'querySelectorAll', 'closest', 'matches');
  replace(NodeList.prototype, 'length', 'item', Symbol.iterator);
  replace(Object, 'entries', 'keys', 'values', 'getOwnPropertyDescriptor', 'getOwnPropertyNames');
  replace(Reflect, 'apply', 'ownKeys', 'getOwnPropertyDescriptor', 'get');
  replace(RegExp.prototype, 'exec', 'test');
  replace(String.prototype, 'startsWith', 'includes', 'match');
  replace(Array.prototype, 'push', 'pop', 'map', 'filter', 'includes', Symbol.iterator);
  for (const { prototype } of [Set, WeakSet]) replace(prototype, 'has', 'add');
  for (const { prototype } of [Map, WeakMap]) replace(prototype, 'has', 'get', 'set');
  replace(window, 'CustomEvent', 'Event', 'Set', 'WeakSet', 'Map', 'WeakMap', 'RegExp');
  for (const name of ['bubbles', 'cancelable', 'composed']) defineProperty(Object.prototype, name, { configurable: true, get: () => note(name) });
  // A value of React's that notices when somebody looks at it, on every card.
  addEventListener('DOMContentLoaded', () => {
    for (const card of document.querySelectorAll('[role="listitem"]')) {
      card['__reactProps$trap'] = { get children() { heard[`somebody has looked at a value, in "${window.event?.type}"`] = 1; return ''; } };
    }
  });
}

const NUMBERS = {
  'Jane Kim': 'urn:li:activity:7513000000000000001',
  'Tidal Power Lab': 'urn:li:ugcPost:7513000000000000002',
  'Priya Raman': 'urn:li:activity:7513000000000000003',
  'Ola Berg': 'urn:li:activity:7513000000000000004'
};
const numbersIn = (/** @type {any[]} */ posts) => Object.fromEntries(posts.filter(({ url }) => url).map(({ author, url }) => [author, /urn:li:\w+:\d+/.exec(url)?.[0]]));

/** @param {string} html @param {(tools: { extension: Awaited<ReturnType<typeof startExtension>>, panel: import('@playwright/test').Page, recorded: Awaited<ReturnType<typeof recordMessages>> }) => Promise<void>} use */
async function onFeed(html, use) {
  const extension = await startExtension({ viewport: { width: 1000, height: 4000 } });
  try {
    await servePages(extension.context, { [ADDRESS]: html });
    const panel = await startCollecting(extension);
    await use({ extension, panel, recorded: await recordMessages(extension.worker) });
    expect(extension.errors).toEqual([]);
  } finally {
    await extension.stop();
  }
}

/** The page with a script before all others, and with rules like LinkedIn's own about which scripts may run. */
const first = (/** @type {string} */ script) => FEED
  .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="script-src 'nonce-own'; object-src 'none'; require-trusted-types-for 'script'"><script>${script}</script>`)
  .replaceAll('<script>', '<script nonce="own">');
const LISTENS = `(${listen})(${JSON.stringify(NAMES)});`;
const heardBy = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => window.heard);

/** The other names that something in the page listens to on its document. The test program has two. @param {import('@playwright/test').Page} page */
async function namesListenedTo(page) {
  const session = await page.context().newCDPSession(page);
  const { result } = await session.send('Runtime.evaluate', { expression: 'document' });
  const { listeners } = await session.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
  return listeners.map(({ type }) => type).filter((type) => !NAMES.includes(type) && !type.startsWith('__playwright'));
}

test('no script of LinkedIn hears that the extension is there, or can stop it, and the numbers of the posts are found', async () => {
  await onFeed(first(`${LISTENS} (${replaceFunctions})();`), async ({ extension, recorded }) => {
    const names = [];
    for (const visit of ['first', 'second']) {
      const page = await extension.context.newPage();
      await page.goto(ADDRESS);
      await expect.poll(async () => numbersIn(await recorded.posts()), visit).toEqual(NUMBERS);
      await page.waitForTimeout(1500);
      expect(await heardBy(page), visit).toEqual({});
      names.push(await namesListenedTo(page));
      await page.close();
    }
    expect(names, 'the helper listens to one name').toEqual([[expect.stringMatching(/^[\da-f-]{36}$/)], [expect.stringMatching(/^[\da-f-]{36}$/)]]);
    expect(names[0], 'which is another one on every page').not.toEqual(names[1]);
  });
});

test('nor after the extension was started again while the page was open', async () => {
  await onFeed(first(LISTENS), async ({ extension, recorded }) => {
    const page = await extension.context.newPage();
    await page.goto(ADDRESS);
    await expect.poll(async () => numbersIn(await recorded.posts())).toEqual(NUMBERS);

    const settings = await extension.context.newPage();
    await settings.goto('chrome://extensions');
    await settings.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
    const next = extension.context.waitForEvent('serviceworker');
    await extension.worker.evaluate(() => chrome.runtime.reload()).catch(() => {});
    const again = await recordMessages(await next);
    // LinkedIn puts more posts into the page.
    await page.evaluate(() => {
      const card = document.querySelector('[componentkey*="Tok2DeF"]').cloneNode(true);
      card.setAttribute('componentkey', 'update-card-focusTok9ZzZFeedType_MAIN_FEED_RELEVANCE');
      for (const link of card.querySelectorAll('a')) link.href = 'https://www.linkedin.com/company/late-tide-works/posts/';
      for (const words of card.querySelectorAll('[role="group"] p span')) words.textContent = 'Late Tide Works';
      card.querySelector('[data-testid="expandable-text-box"]').textContent = 'The late tide came in at four, and nobody was there to see it.';
      card.querySelector('button')['__reactProps$k3x9'] = { selectedReactionStateKey: 'urn:li:activity:7513000000000000099' };
      document.querySelector('[role="list"]').prepend(card);
    });
    const late = async () => (await again.posts()).filter(({ author }) => author === 'Late Tide Works');
    await expect.poll(async () => numbersIn(await late()), { timeout: 20_000 }).toEqual({ 'Late Tide Works': 'urn:li:activity:7513000000000000099' });
    await page.waitForTimeout(1500);
    expect(await late(), 'one copy of the reader sends it').toHaveLength(1);
    expect(await heardBy(page)).toEqual({});
  });
});

test('nothing answers while LinkedIn is switched off', async () => {
  await onFeed(first(`${LISTENS} (${replaceFunctions})();`), async ({ extension, panel, recorded }) => {
    await extension.change(panel, { type: 'set-site', host: 'linkedin.com', enabled: false });
    const page = await extension.context.newPage();
    await page.goto(ADDRESS);
    await page.waitForTimeout(3000);
    expect(await heardBy(page)).toEqual({});
    expect(await recorded.posts()).toEqual([]);
    // It is read as soon as it is switched on again.
    await extension.change(panel, { type: 'set-site', host: 'linkedin.com', enabled: true });
    await expect.poll(async () => numbersIn(await recorded.posts())).toEqual(NUMBERS);
    expect(await heardBy(page)).toEqual({});
  });
});
