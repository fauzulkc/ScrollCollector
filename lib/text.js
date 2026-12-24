/** Small text rules used everywhere. Pure. */

/** Longest post text that is stored. The model reads the beginning (lib/engine/model.js maximumTokens). */
export const MAXIMUM_TEXT = 4000;

/** Compares texts the way a reader does: letters in fancy fonts, capitals and spacing do not matter. @param {string} text */
export function foldText(text) {
  return String(text || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** A short, stable name for a text (53-bit hash, base 36). @param {string} text */
export function hashText(text) {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

/** The beginning of a text, without half an emoji or a space at its end. @param {string} text @param {number} limit */
export function cut(text, limit) {
  return text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}

/** What a page, a file or a stored object says, in one line and not too long. It can be anything. @param {unknown} value @param {number} limit */
export const asText = (value, limit) => (typeof value === 'string' ? cut(value.replace(/\s+/g, ' ').trim(), limit) : '');

/** Cuts a text at a word boundary and shows it. @param {string} text @param {number} [limit] */
export function shorten(text, limit = MAXIMUM_TEXT) {
  if (text.length <= limit) return text;
  const start = cut(text, limit - 1);
  const space = start.search(/\s\S*$/);
  return `${space > limit * 0.8 ? start.slice(0, space).trimEnd() : start}…`;
}

/** Whether shorten() has cut a stored text. A short one can end like this by itself. @param {string} text */
export const isShortened = (text) => text.endsWith('…') && text.length > 0.8 * MAXIMUM_TEXT;

/**
 * foldText() for looking up words: what nobody sees (soft hyphens, characters without width) and the shape of an
 * apostrophe do not matter either.
 * @param {string} text
 */
export function foldForSearch(text) {
  return foldText(text.replace(/[\p{Cf}\uFE0E\uFE0F]/gu, '')).replace(/[‘’ʼ′]/g, "'");
}

/** What a word is made of, except in scripts without spaces between words: there a word can begin and end anywhere. */
const LETTER = '[[\\p{L}\\p{M}\\p{N}_]--[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]]';
const STARTS_WITH_LETTER = new RegExp(`^${LETTER}`, 'v');
const ENDS_WITH_LETTER = new RegExp(`${LETTER}$`, 'v');

/**
 * One test for a list of words and phrases: whole words only, so 'ai' is found in "AI tools" and not in "said".
 * @param {string[]} words   as the person typed them
 * @returns {(text: string) => boolean}
 */
export function wordFinder(words) {
  /** Words that start and end alike share a pattern: together, 500 of them are looked up as fast as one. @type {Map<string, string[]>} */
  const groups = new Map();
  for (const word of words) {
    const folded = foldForSearch(word);
    if (!folded) continue;
    const frame = `${STARTS_WITH_LETTER.test(folded) ? `(?<!${LETTER})` : ''}(?:*)${ENDS_WITH_LETTER.test(folded) ? `(?!${LETTER})` : ''}`;
    const literal = folded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    groups.set(frame, [...(groups.get(frame) ?? []), literal]);
  }
  const patterns = [...groups].map(([frame, literals]) => new RegExp(frame.replace('*', () => literals.join('|')), 'v'));
  if (!patterns.length) return () => false;
  return (text) => {
    const folded = foldForSearch(text);
    return patterns.some((pattern) => pattern.test(folded));
  };
}
