/**
 * Runs in LinkedIn's own page. A card of the new feed does not say which post it shows: the number is only in the
 * values React keeps on its elements, and the page reader cannot see those. It asks with an event on the card, and
 * this script answers with another one, before the first returns. It reads; it changes nothing and sends nothing.
 */
/** The question and the answer. content/sites/linkedin.js uses the same names. */
export const WHICH_POST = 'scrollcollector:which-post';
export const THIS_POST = 'scrollcollector:this-post';

const POST_NUMBER = /urn:li:(?:activity|share|ugcPost):\d+/;
/** Names of values that belong to the post of the card: its reactions, its actions, its author. */
const OWN_VALUE = /(?:^|[^a-z])(?:reaction|socialActivity|socialDetail|identitySwitcherActorContext|feedUpdate|updateActions)[a-z]*-urn:li:/i;
const OWN_NAMES = new Set(['selectedReactionStateKey', 'updateUrn']);
/** React's links from an element to its surroundings: other cards are there. */
const SURROUNDINGS = new Set(['_owner', 'return', 'stateNode']);
const MOST_VALUES = 4000;
const DEEPEST = 8;

document.addEventListener(WHICH_POST, (event) => {
  const card = /** @type {Element} */ (event.target);
  card.dispatchEvent(new CustomEvent(THIS_POST, { detail: numberOf(card) }));
}, true);

/** @param {Element} card @returns {string} '' when it cannot be told */
function numberOf(card) {
  const seen = new Set();
  const mentioned = new Set();
  for (const [name, text] of textsOn(card, seen)) {
    const number = POST_NUMBER.exec(text)?.[0];
    if (!number) continue;
    if (OWN_NAMES.has(name) || OWN_VALUE.test(text)) return number;
    mentioned.add(number);
  }
  // Any other number may be that of a post which this one shares, unless it is the only one there is.
  return mentioned.size === 1 && seen.size < MOST_VALUES ? [...mentioned][0] : '';
}

/**
 * The texts in the values React keeps on a card and on what is in it, each with its name there.
 * @param {Element} card
 * @param {Set<unknown>} seen   the values that were looked at; it ends when there are too many
 * @returns {Generator<[string, string]>}
 */
function* textsOn(card, seen) {
  for (const element of [card, ...card.querySelectorAll('*')]) {
    const kept = Object.entries(element).filter(([name]) => name.startsWith('__reactProps'));
    const waiting = kept.map(([, value]) => ({ value, depth: 0 }));
    for (let next = waiting.pop(); next && seen.size < MOST_VALUES; next = waiting.pop()) {
      const { value, depth } = next;
      if (seen.has(value) || value instanceof Node) continue;
      seen.add(value);
      for (const [name, inner] of Object.entries(value)) {
        if (typeof inner === 'string') yield [name, inner];
        else if (inner && typeof inner === 'object' && depth < DEEPEST && !SURROUNDINGS.has(name)) waiting.push({ value: inner, depth: depth + 1 });
      }
    }
  }
}
