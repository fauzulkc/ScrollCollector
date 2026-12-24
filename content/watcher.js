/**
 * Decides when the posts of a page are read and when they are sent. A fast feed drops a post soon after it was on
 * the screen, so its words are taken as soon as it is in the page, and sent once the person has seen it.
 *
 * What is known about a page is kept here, in memory. Nothing is written into the page.
 */
import { hasGrown } from '../lib/collection/collection.js';
import { isSameText, isWeakKey } from '../lib/identity.js';
import { MAXIMUM_POSTS, MESSAGE, POST_STATUS } from '../lib/messages.js';
import { isDraft, noteDraft } from './text.js';

/** @typedef {import('./site.js').PageSite} PageSite */
/** @typedef {import('./site.js').PostParts} PostParts */
/** @typedef {{ parts: PostParts|null, isSeen: boolean }} Mark   what an element of the page shows at the moment */
/** @typedef {{ parts: PostParts, element: WeakRef<Element>, status: string }} Sent   '' until the answer is there */

/** A copy that starts says so on the document, and an older one in the same page stops. They share nothing else. */
const NEW_COPY = 'scrollcollector:new-copy';
/** Milliseconds from the first change of a page until it is handled, together with those that followed. */
const CHANGES_WAIT = 80;
/** Milliseconds from a post that was seen until it is sent, together with those that followed. */
const SENDING_WAIT = 200;
/** Milliseconds after a key in which a page may still be drawing what was typed somewhere else. */
const DRAWING_WAIT = 2_000;
/** What a page shows after a key in one of these is what it has found, and no copy of a draft. */
const FINDS = 'select, [role="search"] *, input:is([type="search"], [role="searchbox"], [role="combobox"], [aria-autocomplete], [name="q"], [name*="search" i], [id*="search" i], [class*="search" i], [placeholder*="search" i], [name*="filter" i], [placeholder*="filter" i])';
/** The date of a post that leads to its own page. */
const DATED_LINK = 'a[href] time, time a[href]';
/** Milliseconds of looking and of reading, after which the page gets a turn. */
const LONGEST_WORK = 4;
/** Milliseconds until posts are offered again that could not be taken; the last wait repeats. */
const RETRY_WAITS = [5_000, 30_000, 120_000];
const MAXIMUM_RETRIES = 200;
/** How often a page without a readable post is looked at, in milliseconds. Twice in a row is trouble. */
const TROUBLE_WAIT = 10_000;
/** Shares of a post at which the browser reports it. They are close enough to notice half a window of a very long one. */
const SHARES = Array.from({ length: 30 }, (_, step) => 0.5 * 0.8 ** step);

/** @param {PageSite} site */
export function watch(site) {
  const life = new AbortController();
  const sender = createSender(isShowing, stop);
  /** @type {WeakMap<Element, Mark>} */
  let marks = new WeakMap();
  /** The posts of observed boxes. @type {WeakMap<Element, Element>} */
  const posts = new WeakMap();
  /** @type {Set<Element>} */
  const added = new Set();
  /** @type {Set<Element>} */
  const changed = new Set();
  /** @type {Set<Element>} */
  const unread = new Set();
  /** Posts that are visible, or would be if the tab were. @type {Set<Element>} */
  const onScreen = new Set();
  let isReading = false;
  let hasRead = false;
  let looksTroubled = false;
  let writtenAt = -Infinity;
  let handling = 0;
  let working = 0;

  const mutations = new MutationObserver((records) => {
    noteDrafts(records);
    for (const { target, addedNodes } of records) {
      noteChange(target);
      for (const node of addedNodes) if (node instanceof Element) added.add(node);
    }
  });
  const visibility = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, intersectionRatio, intersectionRect } of entries) {
      const post = /** @type {Element} */ (posts.get(target));
      if (isIntersecting && (intersectionRatio >= 0.5 || intersectionRect.height >= innerHeight / 2)) onScreen.add(post);
      else onScreen.delete(post);
    }
    see();
  }, { threshold: SHARES });
  const troubleCheck = setInterval(checkForTrouble, TROUBLE_WAIT);

  /** @param {EventTarget|null} target */
  function noteChange(target) {
    const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    if (element) changed.add(element);
    handling ||= setTimeout(handleChanges, CHANGES_WAIT);
  }

  /**
   * What a page changes while somebody is writing shows what they write, as a preview does; and so does what it puts in
   * the place of that later. A post that comes in at that time does not.
   * @param {MutationRecord[]} records
   */
  function noteDrafts(records) {
    const isWriting = performance.now() - writtenAt < DRAWING_WAIT;
    const redrawn = new Set(records.filter(({ removedNodes }) => Array.from(removedNodes).some(isDraft)).map(({ target }) => target));
    for (const { type, target, addedNodes } of records) {
      if (!isWriting && !redrawn.has(target)) continue;
      if (type === 'characterData') noteDraft(target);
      for (const node of addedNodes) if (!isPost(node)) noteDraft(node);
    }
  }

  /** @param {Node} node */
  function isPost(node) {
    const selector = site.posts || DATED_LINK;
    return node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null);
  }

  /** Remembers when something was typed, and nothing of it. @param {Event} event */
  function noteKey(event) {
    const [field] = event.composedPath();
    // A box that is ticked reports itself, too, but not as something typed.
    const isTyped = event instanceof InputEvent || !(field instanceof HTMLInputElement);
    if (isTyped && field instanceof Element && !field.matches(FINDS)) writtenAt = performance.now();
  }

  function handleChanges() {
    handling = 0;
    // What lies in another added part is looked at with it.
    for (const part of added) if (isInside(part, added)) added.delete(part);
    const passed = new Set();
    for (const part of changed) {
      for (let around = /** @type {Element|null} */ (part); around && !passed.has(around); around = around.parentElement) {
        passed.add(around);
        if (marks.has(around) || (site.posts && around.matches(site.posts))) unread.add(around);
      }
    }
    changed.clear();
    work();
  }

  /** Looks for posts in what was added, and reads them. A page that never stops adding things must not keep them from being read. */
  function work() {
    clearTimeout(working);
    const hasLooked = workThrough(added, (part) => {
      for (const post of postsIn(part)) unread.add(post);
    });
    const hasReadAll = workThrough(unread, take);
    if (!hasLooked || !hasReadAll) working = setTimeout(work);
  }

  /** @param {Element} part @returns {Iterable<Element>} */
  function postsIn(part) {
    if (site.find) return site.find(part);
    const inside = part.querySelectorAll(site.posts);
    return part.matches(site.posts) ? [part, ...inside] : inside;
  }

  /** Reads what an element shows now. @param {Element} post @returns {Mark} */
  function take(post) {
    const before = marks.get(post);
    const now = readPost(post);
    if (now) hasRead = true;
    if (before?.parts && now && isSamePost(before.parts, now)) {
      before.parts = completed(before.parts, now);
      if (before.isSeen) sender.offer(before.parts, post);
      return before;
    }
    const mark = { parts: now, isSeen: false };
    marks.set(post, mark);
    // What cannot be read now is read once more when it is on the screen: only then does its page show it.
    if (now || !before) observe(post);
    return mark;
  }

  /** Pages hold anything, a broken address for example. It must not keep the other posts from being read. @param {Element} post */
  function readPost(post) {
    try {
      return site.read(post, location);
    } catch {
      return null;
    }
  }

  /** @param {Element} post */
  function observe(post) {
    const box = boxOf(post);
    posts.set(box, post);
    // A box that is observed again is reported again, although it has not moved.
    visibility.unobserve(box);
    visibility.observe(box);
  }

  function see() {
    if (document.hidden) return;
    for (const post of onScreen) {
      onScreen.delete(post);
      visibility.unobserve(boxOf(post));
      const mark = post.isConnected ? take(post) : marks.get(post);
      if (!mark?.parts) continue;
      mark.isSeen = true;
      sender.offer(mark.parts, post);
    }
  }

  /** @param {Element|undefined} element @param {string} key */
  function isShowing(element, key) {
    return Boolean(element?.isConnected) && marks.get(/** @type {Element} */ (element))?.parts?.key === key;
  }

  function checkForTrouble() {
    if (hasRead) return clearInterval(troubleCheck);
    const isFull = isReading && !document.hidden && Boolean(site.looksFull?.(document));
    if (isFull && looksTroubled) {
      clearInterval(troubleCheck);
      ask({ type: MESSAGE.PAGE_TROUBLE }, stop);
    }
    looksTroubled = isFull;
  }

  /** @param {boolean} isWanted */
  function setReading(isWanted) {
    if (life.signal.aborted || isWanted === isReading) return;
    isReading = isWanted;
    if (!isReading) return pause();
    mutations.observe(document, { childList: true, subtree: true, characterData: true });
    added.add(document.documentElement);
    handleChanges();
  }

  function pause() {
    mutations.disconnect();
    visibility.disconnect();
    clearTimeout(handling);
    clearTimeout(working);
    handling = 0;
    for (const set of [added, changed, unread, onScreen]) set.clear();
    marks = new WeakMap();
    sender.pause();
  }

  function stop() {
    life.abort();
    clearInterval(troubleCheck);
    pause();
  }

  document.dispatchEvent(new Event(NEW_COPY));
  document.addEventListener(NEW_COPY, stop, { signal: life.signal });
  // "See more" may only uncover what is in the page already, which changes nothing in it.
  document.addEventListener('click', ({ target }) => isReading && noteChange(target), { signal: life.signal, capture: true, passive: true });
  document.addEventListener('input', noteKey, { signal: life.signal, capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return sender.send();
    see();
    sender.retry();
  }, { signal: life.signal });
  chrome.runtime.onMessage.addListener(({ type, enabled, offerAgain }) => {
    if (type !== MESSAGE.PAGE_STATE) return;
    setReading(enabled);
    if (isReading && offerAgain) sender.offerAgain();
  });
  // Without an answer the page is read: the worker refuses the posts of a page that is not wanted.
  ask({ type: MESSAGE.PAGE_READY }, stop).then((answer) => setReading(answer?.enabled ?? true));
}

/**
 * Sends posts, each of them once, and offers those again that could not be taken.
 * @param {(element: Element|undefined, key: string) => boolean} isShowing   whether the page still shows a post there
 * @param {() => void} stop   ends this copy
 */
function createSender(isShowing, stop) {
  /** Every post of this page that was sent or waits for it. @type {Map<string, Sent>} */
  const sent = new Map();
  /** @type {Map<string, Sent>} */
  const waiting = new Map();
  let sending = 0;
  let retrying = 0;
  let failures = 0;

  /** A hidden tab waits until it is visible again. @param {Sent} post */
  function queue(post) {
    waiting.set(post.parts.key, post);
    if (!document.hidden) sending ||= setTimeout(send, SENDING_WAIT);
  }

  function send() {
    clearTimeout(sending);
    sending = 0;
    const all = [...waiting.values()];
    waiting.clear();
    for (let from = 0; from < all.length; from += MAXIMUM_POSTS) deliver(all.slice(from, from + MAXIMUM_POSTS));
  }

  /** @param {Sent[]} posts */
  async function deliver(posts) {
    for (const post of posts) post.status = '';
    const answer = await ask({ type: MESSAGE.POSTS, posts: posts.map((post) => post.parts) }, stop);
    posts.forEach((post, i) => {
      post.status = answer?.results[i] ?? POST_STATUS.RETRY;
    });
    if (posts.every((post) => post.status !== POST_STATUS.RETRY)) failures = 0;
    else retrying ||= setTimeout(retry, RETRY_WAITS[Math.min(failures++, RETRY_WAITS.length - 1)]);
  }

  function retry() {
    clearTimeout(retrying);
    retrying = 0;
    if (document.hidden) return; // it is called again when the tab is visible
    for (const post of [...sent.values()].filter(({ status }) => status === POST_STATUS.RETRY).slice(-MAXIMUM_RETRIES)) waiting.set(post.parts.key, post);
    send();
  }

  return {
    send,
    retry,
    /** @param {PostParts} parts @param {Element} element */
    offer(parts, element) {
      const before = sent.get(parts.key);
      const shownIn = new WeakRef(element);
      if (before && !addsSomething(before.parts, parts)) {
        before.element = shownIn;
        return;
      }
      const post = { parts, element: shownIn, status: '' };
      sent.set(parts.key, post);
      queue(post);
    },
    /** A prompt or an ignore list has changed: what was refused may be wanted now. */
    offerAgain() {
      for (const post of sent.values()) {
        const wasRefused = post.status === POST_STATUS.SKIPPED || post.status === POST_STATUS.IGNORED;
        if (wasRefused && isShowing(post.element.deref(), post.parts.key)) queue(post);
      }
    },
    /** What was not taken because the person switched reading off may be offered when it is on again. */
    pause() {
      clearTimeout(sending);
      clearTimeout(retrying);
      sending = 0;
      retrying = 0;
      waiting.clear();
      for (const [key, { status }] of sent) if (status === '' || status === POST_STATUS.IGNORED) sent.delete(key);
    }
  };
}

/** Whether one of these parts of the page holds this one. @param {Element} part @param {Set<Element>} parts */
function isInside(part, parts) {
  let around = part.parentElement;
  while (around && !parts.has(around)) around = around.parentElement;
  return around !== null;
}

/**
 * Takes parts of the page out of a set and handles them, as long as there is time.
 * @param {Set<Element>} parts
 * @param {(part: Element) => void} handle
 * @returns {boolean} whether none is left
 */
function workThrough(parts, handle) {
  const end = performance.now() + LONGEST_WORK;
  for (const part of parts) {
    if (performance.now() > end) return false;
    parts.delete(part);
    if (part.isConnected) handle(part);
  }
  return true;
}

/** @param {object} message @param {() => void} stop @returns {Promise<any>} the answer, null when there is none */
async function ask(message, stop) {
  try {
    const answer = await chrome.runtime.sendMessage(message);
    return answer?.ok ? answer : null;
  } catch {
    // The extension was updated, switched off or removed: this copy has lost it for good.
    if (!chrome.runtime?.id) stop();
    return null;
  }
}

/** @param {PostParts} before @param {PostParts} now */
function addsSomething(before, now) {
  return hasGrown(before, now) || (!before.author && now.author !== '') || (!before.url && now.url !== '');
}

/**
 * Whether an element still shows the post it showed before. One without an address is named by its words, so its key
 * changes when they grow. And a page may change its own address before its words: then the old words are not a new post.
 * @param {PostParts} before
 * @param {PostParts} now
 */
function isSamePost(before, now) {
  if (before.key === now.key || (before.text === now.text && before.author === now.author)) return true;
  return (isWeakKey(before.key) || isWeakKey(now.key)) && isSameText(before.text, now.text);
}

/** The post as it is shown now, under the best name it had. @param {PostParts} before @param {PostParts} now @returns {PostParts} */
function completed(before, now) {
  const { key, url } = isWeakKey(before.key) && !isWeakKey(now.key) ? now : before;
  return { ...now, key, url: url || now.url };
}

/** The element whose place on the screen is that of the post: one with `display: contents` has none. @param {Element} post */
function boxOf(post) {
  let box = post;
  while (getComputedStyle(box).display === 'contents' && box.firstElementChild) box = box.firstElementChild;
  return box;
}
