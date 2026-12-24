/** Sends the posts of a page to the worker, each of them once, and offers those again that could not be taken. */
import { hasGrown } from '../lib/collection/collection.js';
import { MAXIMUM_POSTS, MESSAGE, POST_STATUS } from '../lib/messages.js';

/** @typedef {import('./site.js').PostParts} PostParts */
/**
 * @typedef {object} Sent
 * @property {PostParts} parts
 * @property {WeakRef<Element>} element   the last one that has shown it
 * @property {number} changes             how often other words have taken the place of those that were sent
 * @property {string} status              what the worker says to it, '' until the answer is there
 */

/** Milliseconds from a post that was seen until it is sent, together with those that followed. */
const SENDING_WAIT = 200;
/** Milliseconds until posts are offered again that could not be taken; the last wait repeats. */
const RETRY_WAITS = [5_000, 30_000, 120_000];
/** How many of them go at once, the newest first. */
const MAXIMUM_RETRIES = 200;
/** Some pages go on showing other words under one address, in a line that runs through for example. So many of them are sent. */
const MAXIMUM_CHANGES = 3;

/**
 * @param {(element: Element|undefined, key: string) => boolean} isShowing   whether the page still shows a post there
 * @param {() => void} stop   ends this copy of the reader
 */
export function createSender(isShowing, stop) {
  /** Every post of this page that was sent. @type {Map<string, Sent>} */
  const sent = new Map();
  /** What goes with the next message. @type {Map<string, Sent>} */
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
    for (const post of posts) {
      post.status = '';
      sent.set(post.parts.key, post);
    }
    const answer = await ask({ type: MESSAGE.POSTS, posts: posts.map((post) => post.parts) }, stop);
    posts.forEach((post, i) => {
      post.status = answer?.results[i] ?? POST_STATUS.RETRY;
    });
    if (posts.every((post) => post.status !== POST_STATUS.RETRY)) failures = 0;
    if (refusedFor(POST_STATUS.RETRY).length > 0) retrying ||= setTimeout(retry, RETRY_WAITS[Math.min(failures++, RETRY_WAITS.length - 1)]);
  }

  /** @param {...string} reasons */
  const refusedFor = (...reasons) => [...sent.values()].filter(({ status }) => reasons.includes(status));

  function retry() {
    clearTimeout(retrying);
    retrying = 0;
    if (document.hidden) return; // it is called again when the tab is visible
    for (const post of refusedFor(POST_STATUS.RETRY).slice(-MAXIMUM_RETRIES)) if (!waiting.has(post.parts.key)) waiting.set(post.parts.key, post);
    send();
  }

  /** A prompt or an ignore list may have changed: what was refused may be wanted now, here or where the page shows it next. */
  function offerAgain() {
    for (const post of refusedFor(POST_STATUS.SKIPPED, POST_STATUS.IGNORED)) {
      if (isShowing(post.element.deref(), post.parts.key)) queue(post);
      else sent.delete(post.parts.key);
    }
  }

  return {
    send,
    retry,
    offerAgain,
    /** @param {string} key */
    hasSent: (key) => sent.has(key),
    /** What was sent under a key, or waits for it. @param {string} key */
    partsOf: (key) => (waiting.get(key) ?? sent.get(key))?.parts,
    /**
     * @param {PostParts} parts
     * @param {Element} element
     * @param {boolean} [isChanged]   the element has shown entirely different words under this key
     */
    offer(parts, element, isChanged = false) {
      const before = waiting.get(parts.key) ?? sent.get(parts.key);
      const changes = before?.changes ?? 0;
      if (before && !addsSomething(before.parts, parts) && !(isChanged && changes < MAXIMUM_CHANGES)) before.element = new WeakRef(element);
      else queue({ parts, element: new WeakRef(element), changes: changes + Number(isChanged), status: '' });
    },
    /** Takes back what an element has shown, if it still waits. @param {string} key @param {Element} element */
    withdraw(key, element) {
      if (waiting.get(key)?.element.deref() === element) waiting.delete(key);
    },
    /** What was on its way when the person switched reading off is offered when it is on again. */
    pause() {
      clearTimeout(sending);
      clearTimeout(retrying);
      sending = 0;
      retrying = 0;
      waiting.clear();
      for (const [key, { status }] of sent) if (status === '') sent.delete(key);
    }
  };
}

/** @param {object} message @param {() => void} stop @returns {Promise<any>} the answer, null when there is none */
export async function ask(message, stop) {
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
