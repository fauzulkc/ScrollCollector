/**
 * What the elements of a page show, and when that is another post. Pages change their words and their addresses one
 * after the other, and the words of one post must never be sent under the address of another: what does not fit
 * together waits for a second look.
 */
import { isMostlySameText, isSameText, isWeakKey } from '../lib/identity.js';

/** @typedef {import('./site.js').PostParts} PostParts */
/**
 * @typedef {object} Sighting   a post that an element shows
 * @property {PostParts|null} parts   null while none can be read
 * @property {boolean} isSeen         a person has seen it
 * @property {boolean} isChanged      the element has shown entirely different words under this address before
 * @property {Doubt|null} doubt       what it shows by now, as long as that may belong to another post
 */
/**
 * @typedef {object} Doubt
 * @property {PostParts} parts
 * @property {boolean} isSeen
 * @property {boolean} isOver   the page has had the time to change everything
 */

/** Milliseconds from a change of a page until everything that belongs to it has changed. */
export const SECOND_LOOK = 1_000;
/** Shorter lines say little: many posts have them. */
const LABEL = 20;

/**
 * @param {Pick<ReturnType<typeof import('./sender.js').createSender>, 'offer'|'withdraw'|'hasSent'|'partsOf'>} sender
 * @param {(element: Element) => void} lookAgain
 */
export function createSightings(sender, lookAgain) {
  /** @type {WeakMap<Element, Sighting>} */
  const sightings = new WeakMap();
  /** @type {Set<Element>} */
  const doubtful = new Set();

  /** @param {Element} element @param {Sighting} sighting */
  function offer(element, sighting) {
    if (!sighting.parts || !sighting.isSeen || sighting.doubt) return;
    sender.offer(sighting.parts, element, sighting.isChanged);
    sighting.isChanged = false;
  }

  /** What an element has shown was a post of its own, whatever it shows now. @param {Element} element */
  function keep(element) {
    const sighting = sightings.get(element);
    if (!sighting) return;
    settle(element, sighting);
    offer(element, sighting);
  }

  /** @param {Element} element @param {Sighting} sighting */
  function settle(element, sighting) {
    sighting.doubt = null;
    doubtful.delete(element);
  }

  /** @param {Element} element @param {Sighting} sighting @param {PostParts} parts @param {boolean} isSeen */
  function wait(element, sighting, parts, isSeen) {
    if (sighting.doubt) return Object.assign(sighting.doubt, { parts, isSeen });
    const doubt = { parts, isSeen, isOver: false };
    sighting.doubt = doubt;
    doubtful.add(element);
    setTimeout(() => {
      doubt.isOver = true;
      if (sighting.doubt === doubt) lookAgain(element);
    }, SECOND_LOOK);
  }

  return {
    keep,

    /** @param {Element} element */
    of: (element) => sightings.get(element),

    /**
     * An element was read.
     * @param {Element} element
     * @param {PostParts|null} now   the post it shows
     * @returns {Sighting}
     */
    note(element, now) {
      const sighting = sightings.get(element) ?? { parts: null, isSeen: false, isChanged: false, doubt: null };
      const { parts: before, doubt } = sighting;
      sightings.set(element, sighting);
      const wasSent = before !== null && sender.hasSent(before.key);
      // A page that shows its next post in a new place may still have the address of the last one.
      const known = before ?? (now && sender.partsOf(now.key));
      const answer = now && known ? compare(known, now, { wasSent, isAtLast: doubt?.isOver === true }) : 'other';
      const isSeen = doubt !== null && doubt.isSeen && now !== null && isSameText(doubt.parts.text, now.text);
      // What still waits to be sent is what the page shows now.
      if (before && !wasSent && answer !== 'other') sender.withdraw(before.key, element);
      if (now && answer === 'unclear') {
        wait(element, sighting, now, isSeen);
        return sighting;
      }
      if (before && now && answer === 'same') {
        settle(element, sighting);
        sighting.parts = completed(before, now, wasSent);
        sighting.isSeen ||= isSeen;
        offer(element, sighting);
        return sighting;
      }
      keep(element);
      const next = { parts: now, isSeen, isChanged: before !== null && before.key === now?.key, doubt: null };
      sightings.set(element, next);
      offer(element, next);
      return next;
    },

    /** A person sees what an element shows. @param {Element} element */
    see(element) {
      const sighting = sightings.get(element);
      if (!sighting) return;
      (sighting.doubt ?? sighting).isSeen = true;
      offer(element, sighting);
    },

    /** Nobody may be there for the second look. What was seen before is sure. */
    offerDoubtful() {
      for (const element of doubtful) {
        const { parts, isSeen } = /** @type {Sighting} */ (sightings.get(element));
        if (parts && isSeen) sender.offer(parts, element);
      }
    }
  };
}

/**
 * Whether an element still shows the post it showed before.
 * @param {PostParts} before
 * @param {PostParts} now
 * @param {{ wasSent: boolean, isAtLast: boolean }} state   isAtLast: nothing more is expected to change
 * @returns {'same'|'other'|'unclear'}
 */
function compare(before, now, { wasSent, isAtLast }) {
  const isOneAuthor = before.author === now.author || !before.author || !now.author;
  // One without an address is named by its words, so its key changes when they grow, and again when its address comes.
  const isOneName = before.key === now.key || isWeakKey(before.key) || isWeakKey(now.key);
  if (isOneName && isOneAuthor && isSameText(before.text, now.text)) return 'same';
  const [linesBefore, lines] = [before, now].map(({ text }) => text.split('\n'));
  const isMostlyOneText = isMostlySameText(before.text, now.text);
  const isCorrected = isMostlyOneText && before.key === now.key;
  // A page may change its own address before its words: as long as they are the old ones, they are no new post.
  const isMoved = isMostlyOneText && before.key !== now.key && isOneAuthor && linesBefore[0] === lines[0];
  if (isAtLast) return isCorrected || isMoved ? 'same' : 'other';
  if (isCorrected || isMoved) return isMoved === wasSent ? 'same' : 'unclear';
  const isHalfDone = before.key === now.key || linesBefore.some((line) => line.length >= LABEL && lines.includes(line));
  return isHalfDone ? 'unclear' : 'other';
}

/**
 * The post as the page shows it now. What was sent keeps the name under which it was sent, unless that said little.
 * @param {PostParts} before
 * @param {PostParts} now
 * @param {boolean} wasSent
 * @returns {PostParts}
 */
function completed(before, now, wasSent) {
  const isBetter = isWeakKey(before.key) === isWeakKey(now.key) ? !wasSent : isWeakKey(before.key);
  const { key, url } = isBetter ? now : before;
  return { ...now, key, url: url || now.url || before.url };
}
