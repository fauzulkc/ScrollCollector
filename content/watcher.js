/**
 * Decides when the posts of a page are read and when they are sent. A fast feed drops a post soon after it was on
 * the screen, so its words are taken as soon as it is in the page, and sent once the person has seen it.
 *
 * What is known about a page is kept here, in memory. Nothing is written into the page.
 */
import { cleanUrl } from '../lib/identity.js';
import { MESSAGE } from '../lib/messages.js';
import { isTyped } from './closed.js';
import { watchEditors } from './editors.js';
import { createRest, createWork, isNoticed } from './pace.js';
import { ask, createSender } from './sender.js';
import { createSightings, SECOND_LOOK } from './sightings.js';

/** @typedef {import('./site.js').PageSite} PageSite */
/** @typedef {{ time: number, isLong: boolean, height: number }} Cost   milliseconds that reading a post took, whether a person notices that, and how high it was */

/** A copy that starts says so on the document, and an older one in the same page stops. They share nothing else. */
const NEW_COPY = 'scrollcollector:new-copy';
/** Milliseconds from the first change of a page until it is handled, together with those that followed. */
const CHANGES_WAIT = 80;
/** How often a page without a readable post is looked at, in milliseconds. Twice in a row is trouble. */
const TROUBLE_WAIT = 10_000;
/** Shares of a post at which the browser reports it. They are close enough to notice half a window of a very long one. */
const SHARES = Array.from({ length: 30 }, (_, step) => 0.5 * 0.8 ** step);

/** @param {PageSite} site */
export function watch(site) {
  const life = new AbortController();
  const sender = createSender(isShowing, stop);
  const sightings = createSightings(sender, readAgain);
  /** @type {WeakMap<Element, Cost>} */
  const costs = new WeakMap();
  /** The posts of observed boxes. @type {WeakMap<Element, Element>} */
  const posts = new WeakMap();
  /** Parts of the page in which nobody has looked for posts yet. @type {Set<Element>} */
  const added = new Set();
  /** Parts in which that has failed for the whole. @type {Set<Element>} */
  const broken = new Set();
  /** @type {Set<Element>} */
  const changed = new Set();
  /** Posts that have to be read at once. @type {Set<Element>} */
  const unread = new Set();
  /** Posts that have changed since they were read. @type {Set<Element>} */
  const stale = new Set();
  /** Posts that are visible, or would be if the tab were. This is known also while nothing is read. @type {Set<Element>} */
  const onScreen = new Set();
  const restOfLooking = createRest();
  const restOfReading = createRest();
  const { work, stop: stopWork } = createWork([
    { elements: onScreen, handle: see, rest: () => (document.hidden ? Infinity : 0) },
    { elements: added, handle: look, rest: () => 0 },
    { elements: unread, handle: read, rest: () => 0 },
    { elements: broken, handle: look, rest: restOfLooking.left },
    { elements: stale, handle: read, rest: restOfReading.left }
  ]);
  /** The address of the page when it was looked at as a whole. */
  let address = '';
  let hasMissedChanges = false;
  let isReading = false;
  let hasRead = false;
  let looksTroubled = false;
  let handling = 0;
  let returning = 0;

  const editors = watchEditors(site.posts);
  // Also while nothing is read: what was written then must be known when reading goes on.
  const mutations = new MutationObserver((records) => {
    editors.noteChanges(records);
    if (!isReading) return;
    for (const { target, addedNodes } of records) {
      const element = target instanceof Element ? target : target.parentElement;
      if (element) changed.add(element);
      for (const node of addedNodes) if (node instanceof Element) added.add(node);
    }
    handleSoon();
  });
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const post = /** @type {Element} */ (posts.get(entry.target));
      if (isInSight(entry)) onScreen.add(post);
      else onScreen.delete(post);
    }
    if (isReading) work();
  }, { threshold: SHARES });
  const troubleCheck = setInterval(checkForTrouble, TROUBLE_WAIT);

  function handleSoon() {
    if (isReading) handling ||= setTimeout(handleChanges, CHANGES_WAIT);
  }

  function handleChanges() {
    clearTimeout(handling);
    handling = 0;
    noteAddress();
    // What lies in another added part is looked at with it.
    for (const part of added) if (isInside(part, added)) added.delete(part);
    const passed = new Set();
    for (const part of changed) for (const post of postsAround(part, passed)) (sightings.of(post)?.parts ? stale : unread).add(post);
    changed.clear();
    work();
  }

  /**
   * The posts that an element is, or stands in.
   * @param {Element} part
   * @param {Set<Element>} [passed]   elements that were asked about before
   */
  function* postsAround(part, passed = new Set()) {
    for (let around = /** @type {Element|null} */ (part); around && !passed.has(around); around = around.parentElement) {
      passed.add(around);
      if (sightings.of(around) || (site.posts && around.matches(site.posts))) yield around;
    }
  }

  /** Many sites go to their next page without loading one. Some do so again and again while a person scrolls. */
  function noteAddress() {
    if (address === cleanUrl(location.href)) return;
    const wait = restOfLooking.left();
    if (wait === 0) return lookAtPage();
    clearTimeout(returning);
    returning = setTimeout(handleSoon, wait);
  }

  /** Looks at the page as if it had just been opened. What was known of it belongs to the address it had. */
  function lookAtPage() {
    address = cleanUrl(location.href);
    // A new article is read at once. The next new address waits for that instead: some pages have one all the time.
    restOfLooking.add(restOfReading.end());
    added.add(document.documentElement);
  }

  /** @param {Element} part */
  function look(part) {
    if (!part.isConnected) return;
    const isPage = part === document.documentElement;
    const start = performance.now();
    const found = attempt(() => postsIn(part));
    // The whole page is looked at again and again on some sites.
    if (isPage || !found) restOfLooking.after(performance.now() - start);
    // One unexpected value costs the posts of the part that holds it, and not those of the whole page.
    if (!found) for (const child of part.children) broken.add(child);
    for (const post of found ?? []) {
      const parts = sightings.of(post)?.parts;
      if (!parts) unread.add(post);
      // Another address of the page is no other address of what it has shown before.
      else if (!isPage || hasMissedChanges || !sender.hasSent(parts.key)) stale.add(post);
    }
    if (isPage) hasMissedChanges = false;
  }

  /** @param {Element} part @returns {Element[]} */
  function postsIn(part) {
    if (site.find) return Array.from(site.find(part));
    const inside = Array.from(part.querySelectorAll(site.posts));
    return part.matches(site.posts) ? [part, ...inside] : inside;
  }

  /** While it is unclear which post an element shows, a long one is not read again for each change. @param {Element} post */
  const waitsForSecondLook = (post) => costs.get(post)?.isLong === true && sightings.of(post)?.doubt?.isOver === false;

  /** @param {Element} post */
  function read(post) {
    if (!post.isConnected) return sightings.keep(post);
    if (waitsForSecondLook(post)) return;
    const before = sightings.of(post);
    const sighting = take(post);
    const { time, isLong } = /** @type {Cost} */ (costs.get(post));
    if (sighting === before && !isLong) restOfReading.after(time);
    const { parts, isSeen } = sighting.doubt ?? sighting;
    // What cannot be read now is read once more when it is on the screen: only then does its page show it.
    if (parts ? !isSeen : !before) observe(post);
  }

  /** @param {Element} post */
  function take(post) {
    // Whoever is the first to ask for a place waits until the page is laid out. It needs that anyway, so it does not count.
    const { height } = post.getBoundingClientRect();
    const start = performance.now();
    const parts = isTyped(post) ? null : attempt(() => site.read(post, location));
    const time = performance.now() - start;
    if (parts) hasRead = true;
    const sighting = sightings.note(post, parts);
    const isLong = isNoticed(post, time);
    costs.set(post, { time, isLong, height });
    // The rest of a page that has a new address already is on its way.
    const isOnItsWay = sighting.doubt !== null && sighting.parts !== null && sighting.parts.key !== parts?.key;
    if (isLong && !isOnItsWay) restOfReading.after(time);
    return sighting;
  }

  /** @param {Element} post */
  function readAgain(post) {
    if (!isReading) return;
    stale.add(post);
    work();
  }

  /** @param {Element} post */
  function observe(post) {
    const box = boxOf(post);
    posts.set(box, post);
    // A box that is observed again is reported again, although it has not moved.
    visibility.unobserve(box);
    visibility.observe(box);
  }

  /** A person sees a post. @param {Element} post */
  function see(post) {
    visibility.unobserve(boxOf(post));
    const isResting = costs.get(post)?.isLong && restOfReading.left() > 0;
    if (post.isConnected && !isResting && !waitsForSecondLook(post)) take(post);
    sightings.see(post);
  }

  /** @param {Element|undefined} element @param {string} key */
  function isShowing(element, key) {
    return element !== undefined && element.isConnected && sightings.of(element)?.parts?.key === key;
  }

  /** "See more" may only uncover what is in the page already, at once or a moment later. That changes nothing in it. @param {Event} event */
  function noteClick({ target }) {
    if (!isReading || !(target instanceof Element)) return;
    for (const post of postsAround(target)) {
      const cost = costs.get(post);
      if (!cost?.isLong) unread.add(post);
      setTimeout(() => {
        if (!cost?.isLong || post.getBoundingClientRect().height !== cost.height) readAgain(post);
      }, SECOND_LOOK);
    }
    handleSoon();
  }

  /** Nobody knows whether the person comes back: what has changed in the posts they saw is read now, however long that takes. */
  function leave() {
    if (handling) handleChanges();
    for (const post of onScreen) {
      onScreen.delete(post);
      see(post);
    }
    for (const post of stale) {
      if (!sightings.of(post)?.isSeen) continue;
      stale.delete(post);
      read(post);
    }
    sightings.offerDoubtful();
    sender.send();
  }

  function checkForTrouble() {
    if (hasRead) return clearInterval(troubleCheck);
    const isFull = isReading && !document.hidden && attempt(() => site.looksFull?.(document)) === true;
    if (isFull && looksTroubled) {
      clearInterval(troubleCheck);
      ask({ type: MESSAGE.PAGE_TROUBLE }, stop);
    }
    looksTroubled = isFull;
  }

  /** Without an answer the page is read: the worker refuses the posts of a page that is not wanted. */
  async function start() {
    const answer = await ask({ type: MESSAGE.PAGE_READY }, stop);
    setReading(answer?.enabled ?? true);
  }

  /** @param {boolean} isWanted */
  function setReading(isWanted) {
    if (life.signal.aborted || isWanted === isReading) return;
    isReading = isWanted;
    if (!isReading) return pause();
    hasMissedChanges = true;
    lookAtPage();
    handleChanges();
    // Nobody has told the page what became of the prompts meanwhile.
    sender.offerAgain();
    sender.retry();
  }

  function pause() {
    clearTimeout(handling);
    clearTimeout(returning);
    handling = 0;
    stopWork();
    for (const set of [added, broken, changed, unread, stale]) set.clear();
    sender.pause();
  }

  function stop() {
    life.abort();
    isReading = false;
    mutations.disconnect();
    visibility.disconnect();
    clearInterval(troubleCheck);
    pause();
  }

  editors.noteFields(document.documentElement);
  mutations.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['contenteditable', 'href'] });
  document.dispatchEvent(new Event(NEW_COPY));
  document.addEventListener(NEW_COPY, stop, { signal: life.signal });
  document.addEventListener('click', editors.noteClick, { signal: life.signal, capture: true, passive: true });
  document.addEventListener('click', noteClick, { signal: life.signal, capture: true, passive: true });
  // Some kinds of fields send only the first of these.
  for (const type of ['beforeinput', 'input']) document.addEventListener(type, editors.noteKey, { signal: life.signal, capture: true, passive: true });
  for (const type of ['blur', 'focus']) addEventListener(type, editors.noteFocus, { signal: life.signal });
  document.addEventListener('visibilitychange', () => {
    if (!isReading) return;
    if (document.hidden) return leave();
    work();
    sender.retry();
  }, { signal: life.signal });
  // Where a browser does not say this, the next change of the page shows it.
  /** @type {any} */ (globalThis).navigation?.addEventListener('currententrychange', handleSoon, { signal: life.signal });
  // With the Back button a page comes back as it was left. Nobody has told it what was changed since.
  addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    setReading(false);
    start();
  }, { signal: life.signal });
  chrome.runtime.onMessage.addListener(({ type, enabled, offerAgain }) => {
    if (type !== MESSAGE.PAGE_STATE) return;
    setReading(enabled);
    if (isReading && offerAgain) sender.offerAgain();
  });
  start();
}

/** Pages hold anything, a broken address for example. One part of them must not keep the others from being read. @template Answer @param {() => Answer} work @returns {Answer|null} */
function attempt(work) {
  try {
    return work();
  } catch {
    return null;
  }
}

/** Whether one of these parts of the page holds this one. @param {Element} part @param {Set<Element>} parts */
function isInside(part, parts) {
  let around = part.parentElement;
  while (around && !parts.has(around)) around = around.parentElement;
  return around !== null;
}

/** Whether half of a post is in the window, or half of as much of it as fits in there. @param {IntersectionObserverEntry} entry */
function isInSight({ isIntersecting, intersectionRatio, intersectionRect: seen, boundingClientRect: whole }) {
  if (!isIntersecting || intersectionRatio >= 0.5) return isIntersecting;
  return seen.height >= Math.min(whole.height, innerHeight) / 2 && seen.width >= Math.min(whole.width, innerWidth) / 2;
}

/** The element whose place on the screen is that of the post: one with `display: contents` has none. @param {Element} post */
function boxOf(post) {
  let box = post;
  while (getComputedStyle(box).display === 'contents') {
    const inside = Array.from(box.children).find((part) => getComputedStyle(part).display !== 'none');
    if (!inside) return box;
    box = inside;
  }
  return box;
}
