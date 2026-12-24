// @vitest-environment happy-dom
/**
 * What somebody writes is never read, nor what a page shows of it: content/editors.js, together with the watcher and
 * the readers of the sites. The pages are in fixtures/pages/editors.js; browser/pages-editors.spec.js shows them to Chrome.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EDITORS, OPEN_PAGES } from './fixtures/pages/editors.js';

const DRAFT = 'DRAFT of an answer that nobody else may see, longer than most of the posts here.';

/** What the page sent. @type {{ type: string, posts?: import('../lib/messages.js').PagePost[] }[]} */
let messages;
/** Everything the reader looks at, so that it can be shown to it again. @type {Set<SeesEverything>} */
let observers;

/** A window in which the whole page is on the screen. */
class SeesEverything {
  /** @param {IntersectionObserverCallback} callback */
  constructor(callback) {
    this.callback = callback;
    observers.add(this);
  }

  /** @param {Element} target */
  observe(target) {
    setTimeout(() => this.callback([{ target, isIntersecting: true, intersectionRatio: 1, intersectionRect: { height: 100 } }]));
  }

  unobserve() {}

  disconnect() {}
}

beforeEach(() => {
  vi.useFakeTimers();
  messages = [];
  observers = new Set();
  vi.stubGlobal('IntersectionObserver', SeesEverything);
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'scrollcollector',
      onMessage: { addListener() {} },
      async sendMessage(message) {
        messages.push(structuredClone(message));
        return { ok: true, enabled: true, results: message.posts?.map(() => 'collected') };
      }
    }
  });
});

afterEach(() => {
  chrome.runtime.id = undefined;
  document.dispatchEvent(new Event('scrollcollector:new-copy'));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** @param {number} milliseconds */
const wait = (milliseconds) => vi.advanceTimersByTimeAsync(milliseconds);

/** Opens a page and starts the reader in it, as Chrome does. @param {string} address @param {string} html */
async function open(address, html) {
  window.happyDOM.setURL(address);
  document.documentElement.innerHTML = html;
  vi.resetModules();
  const [{ watch }, { siteFor }] = await Promise.all([import('../content/watcher.js'), import('../content/sites/index.js')]);
  watch(siteFor(location.hostname));
  await wait(500);
}

/** Writes into a field, and lets the page rest until nothing of it can be a consequence of the last key. @param {string} selector */
async function write(selector) {
  const field = /** @type {HTMLTextAreaElement} */ (document.querySelector(selector));
  field.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true }));
  if (field.localName === 'textarea') field.value = DRAFT;
  else field.append(DRAFT);
  field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
  await wait(5000);
}

/** The authors of the posts that were sent, each post once. */
function authors() {
  const posts = new Map(messages.flatMap(({ posts: some = [] }) => some.map((post) => [post.key, post.author])));
  return [...posts.values()];
}

const everything = () => JSON.stringify(messages);

describe('a draft that a page shows five seconds after the last key is in no message', () => {
  test.each(EDITORS.filter(({ isPlaced }) => !isPlaced).map((page) => /** @type {const} */ ([page.name, page])))('%s', async (_, page) => {
    await open(page.address, page.html);
    page.begin?.();
    await wait(500);
    await write(page.field);
    page.show(DRAFT);
    await wait(500);
    expect(document.body.textContent).toContain('DRAFT');
    expect(everything()).not.toContain('DRAFT');
    expect(authors()).toEqual(page.authors);
  });
});

describe('what others have written is read, although somebody could write there', () => {
  test.each(OPEN_PAGES.map((page) => /** @type {const} */ ([page.name, page])))('%s', async (_, page) => {
    await open(page.address, page.html);
    await wait(5000);
    page.change();
    await wait(500);
    expect(authors()).toEqual(page.authors);
  });
});
