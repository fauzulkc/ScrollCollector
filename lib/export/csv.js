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

/** What a spreadsheet calculates when a cell begins with it. */
const FORMULA = /^[=+\-@\t＝＋－＠]/;
/**
 * In much of Europe spreadsheets separate cells at semicolons, and every semicolon, tab or line break of a text can begin
 * one. A point of a list ("- bread") is no formula: such a sign alone calculates nothing.
 */
const FORMULA_WITHIN = /(?!^)([;\t\n][\s"]*)(?=[=＝]|[+\-@＋－＠][^;\t\n]*[(|!])/g;

/** @param {Entry[]} entries @returns {Generator<string>} the file in pieces */
export function* toCsv(entries) {
  // Without a byte order mark Excel does not read the file as UTF-8.
  yield `\ufeff${row(COLUMNS.map(([title]) => title))}`;
  for (const entry of entries) yield row(COLUMNS.map(([, valueOf]) => valueOf(entry)));
}

/** @param {string[]} values */
const row = (values) => `${values.map(cell).join(',')}\r\n`;

/**
 * An apostrophe in front makes a formula a text. A line break inside a cell is one character, because two of them end a
 * row.
 * @param {string} value
 */
function cell(value) {
  const text = wholeCharacters(value).replace(/\r\n?/g, '\n').replaceAll('"', '""').replace(FORMULA_WITHIN, "$1'");
  return `"${FORMULA.test(text) ? `'${text}` : text}"`;
}
