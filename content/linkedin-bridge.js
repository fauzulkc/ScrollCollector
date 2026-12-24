/**
 * A card of LinkedIn's new feed does not say which post it shows: the number is only in the values React keeps on its
 * elements, and the page reader cannot see those, because Chrome keeps it apart from the page. So a helper runs in the
 * page itself. The reader asks it with an event on the card, and it answers with another one, before the first returns.
 * It reads; it changes nothing and sends nothing.
 *
 * LinkedIn's own scripts must not notice any of this. Both events have a name that is made up for every page, and only
 * the reader and its helper know it. They agree on it when a page begins, before the first script of the page
 * (linkedin-page.js and linkedin-name.js). In a tab that was open already the worker tells both (worker/pages.js).
 */

/** The only event whose name anybody could know. It is sent when there is nobody yet who could hear it. */
export const MEETING = 'scrollcollector:meeting';

/** @typedef {{ value: object, depth: number, rest: Waiting|null }} Waiting   values that are still to be looked at, the latest first */

/**
 * The helper. Chrome puts this function alone into a tab that was open already, so it uses nothing from outside. A page
 * can put functions of its own in the place of the browser's, and would then see who calls them: this one keeps the few
 * it needs as they are when it starts, and it runs no function of the page.
 * @param {string} name   of the question, an event on a card, and of the answer
 */
export function answerFor(name) {
  const { apply, getOwnPropertyDescriptor, ownKeys } = Reflect;
  const { addEventListener, dispatchEvent } = EventTarget.prototype;
  const { querySelectorAll } = Element.prototype;
  const { exec } = RegExp.prototype;
  const { add, has } = WeakSet.prototype;
  const targetOf = /** @type {() => Element} */ (getOwnPropertyDescriptor(Event.prototype, 'target')?.get);
  const Answer = CustomEvent;
  const Values = WeakSet;

  const POST_NUMBER = /urn:li:(?:activity|share|ugcPost):\d+/;
  /** Names of values that belong to the post of the card: its reactions, its actions, its author. */
  const OWN_VALUE = /(?:^|[^a-z])(?:reaction|socialActivity|socialDetail|identitySwitcherActorContext|feedUpdate|updateActions)[a-z]*-urn:li:/i;
  const OWN_NAME = /^(?:selectedReactionStateKey|updateUrn)$/;
  const KEPT_BY_REACT = /^__reactProps/;
  /** Links from an element to its surroundings: other cards are there. */
  const SURROUNDINGS = /^(?:_owner|return|stateNode|__react.*)$/;
  const MOST_VALUES = 4000;
  const DEEPEST = 8;

  const found = (/** @type {RegExp} */ pattern, /** @type {string} */ text) => /** @type {string|undefined} */ (apply(exec, pattern, [text])?.[0]);
  /** What is kept under a name. A function that works it out is left alone. @param {object} holder @param {string|symbol} key */
  const valueOf = (holder, key) => getOwnPropertyDescriptor(holder, key)?.value;

  /** @param {Element} card @returns {string} '' when it cannot be told */
  function numberOf(card) {
    const seen = new Values();
    const inside = apply(querySelectorAll, card, ['*']);
    let looks = 0;
    let mentioned = '';
    let isOnlyOne = true;
    for (let element = card, next = 0; element; element = inside[next++]) {
      let waiting = /** @type {Waiting|null} */ (null);
      const kept = ownKeys(element);
      for (let i = 0; i < kept.length; i++) {
        if (typeof kept[i] !== 'string' || !found(KEPT_BY_REACT, /** @type {string} */ (kept[i]))) continue;
        waiting = { value: valueOf(element, kept[i]) ?? {}, depth: 0, rest: waiting };
      }
      while (waiting && looks < MOST_VALUES) {
        const { value, depth, rest } = /** @type {Waiting} */ (waiting);
        waiting = rest;
        if (apply(has, seen, [value])) continue;
        apply(add, seen, [value]);
        looks++;
        const keys = ownKeys(value);
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i];
          const inner = typeof key === 'string' ? valueOf(value, key) : null;
          if (typeof inner === 'string') {
            const number = found(POST_NUMBER, inner);
            if (!number) continue;
            if (found(OWN_NAME, /** @type {string} */ (key)) || found(OWN_VALUE, inner)) return number;
            if (mentioned && mentioned !== number) isOnlyOne = false;
            mentioned = number;
          } else if (inner && typeof inner === 'object' && depth < DEEPEST && !found(SURROUNDINGS, /** @type {string} */ (key))) {
            waiting = { value: inner, depth: depth + 1, rest: waiting };
          }
        }
      }
    }
    // Any other number may be that of a post which this one shares, unless it is the only one there is.
    return isOnlyOne && looks < MOST_VALUES ? mentioned : '';
  }

  let isAnswering = false;
  apply(addEventListener, document, [name, (/** @type {Event} */ question) => {
    // The answer comes by here, too.
    if (isAnswering) return;
    isAnswering = true;
    try {
      const card = apply(targetOf, question, []);
      apply(dispatchEvent, card, [new Answer(name, /** @type {object} */ ({ __proto__: null, detail: numberOf(card) }))]);
    } catch {
      // The page would hear of a mistake, and in which file it was made.
    } finally {
      isAnswering = false;
    }
  }, true]);
}

/**
 * The name, among the things that the scripts of the extension share in a page and no script of the page can see. It is
 * kept under a symbol, because <div id="name"> is `globalThis.name` for all of them. Chrome puts this function alone
 * into a page, too.
 * @param {string} [proposed]   taken when there is no name yet
 * @returns {string} '' when there is none: then there is no helper in this page
 */
export function sharedName(proposed = '') {
  const shared = /** @type {Record<symbol, string>} */ (/** @type {unknown} */ (globalThis));
  const place = Symbol.for('name of the questions to the helper');
  shared[place] ||= proposed;
  return shared[place];
}
