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

/** Cuts a text at a word boundary. @param {string} text @param {number} [limit] */
export function shorten(text, limit = MAXIMUM_TEXT) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const space = cut.search(/\s\S*$/);
  return `${(space > limit * 0.8 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Scripts that are written without spaces between words, where a word boundary cannot be asked for. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * One test for a list of words and phrases: whole words only, so 'ai' is found in "AI tools" and not in "said".
 * @param {string[]} words   as the person typed them
 * @returns {(text: string) => boolean}
 */
export function wordFinder(words) {
  const parts = [];
  for (const word of words) {
    const folded = foldText(word);
    if (!folded) continue;
    const body = folded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
    const before = UNSPACED.test(Array.from(folded)[0]) ? '' : '(?<![\\p{L}\\p{N}_])';
    const after = UNSPACED.test(Array.from(folded).at(-1) ?? '') ? '' : '(?![\\p{L}\\p{N}_])';
    parts.push(`${before}${body}${after}`);
  }
  if (!parts.length) return () => false;
  const pattern = new RegExp(parts.join('|'), 'u');
  return (text) => pattern.test(foldText(text));
}
