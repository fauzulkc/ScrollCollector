/** A table for Excel, LibreOffice and other spreadsheets. Pure. */
import { promptName, siteName } from '../../panel/format.js';
import { BAND, strengthLabel } from '../matching/matching.js';
import { topicName } from '../matching/topics.js';
import { localTime, wholeCharacters } from './entry.js';

/** @typedef {import('./entry.js').Entry} Entry */

/** @type {[string, (entry: Entry) => string][]} */
const COLUMNS = [
  ['Collected at', ({ post }) => localTime(post.at)],
  ['Site', ({ post }) => siteName(post.site)],
  ['Author', ({ post }) => post.author],
  ['Author address', ({ post }) => post.authorUrl],
  ['Address', ({ post }) => post.url],
  ['Text', ({ post }) => post.text],
  ['Topic', ({ topic }) => topicName(topic)],
  ['Favourite', ({ post }) => (post.favourite ? 'yes' : 'no')],
  ['Promoted', ({ post }) => (post.ad ? 'yes' : 'no')],
  ['Matches', ({ matches }) => matches.map(({ prompt, strength, band }) => `${band === BAND.MATCH ? '' : 'possible match: '}${promptName(prompt)} ${strengthLabel(strength)}`).join('; ')]
];

/** @param {Entry[]} entries @returns {Generator<string>} the file in pieces */
export function* toCsv(entries) {
  // Without a byte order mark Excel does not read the file as UTF-8.
  yield `\ufeff${row(COLUMNS.map(([title]) => title))}`;
  for (const entry of entries) yield row(COLUMNS.map(([, valueOf]) => valueOf(entry)));
}

/** @param {string[]} values */
const row = (values) => `${values.map(cell).join(',')}\r\n`;

/**
 * A spreadsheet would calculate a cell that starts like a formula; an apostrophe in front makes it text. A line break
 * inside a cell is one character, because two of them end a row.
 * @param {string} value
 */
function cell(value) {
  const text = wholeCharacters(value).replace(/\r\n?/g, '\n').replaceAll('"', '""');
  return `"${/^[=+\-@\t]/.test(text) ? `'${text}` : text}"`;
}
