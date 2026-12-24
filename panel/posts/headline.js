/** The headline of a post. Pure. */

/** The longest one, in characters. */
const LONGEST = 120;

/**
 * The first paragraph of a text, if it is short and others follow it: then somebody has written a headline. The
 * beginning of a sentence is none, and shown as if it were one it reads worse.
 * @param {string} text @returns {string} '' when there is none
 */
export function headlineOf(text) {
  const end = text.search(/\n\s*\n/);
  return end > 0 && end <= LONGEST ? text.slice(0, end) : '';
}
