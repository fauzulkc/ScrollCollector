/** Takes e-mail addresses and phone numbers out of a text before a cloud service gets it. Pure. */

const EMAIL = /[\p{L}\p{N}._%+'-]+@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;

/** What people write between the digits of a phone number. A comma is not among them: it belongs to amounts. */
const GAP = String.raw`[\p{Zs}().\/‐-–-]`;
/** Not in the middle of a word, an address, an amount or a time. */
const START = String.raw`(?<![\p{L}\p{N}_\/-])(?<!\d[.,:])`;
/** 10 000 000, and the place in 10 000 000 000 where a number with a zero seems to begin */
const AMOUNT = String.raw`\d{1,3}(?:[\p{Zs}.]\d{3}){2}(?!${GAP}?\d)`;
const INSIDE_AMOUNT = String.raw`(?<=\d\p{Zs})\d{3}(?:\p{Zs}\d{3})+(?!\d)`;

/** +44 20 7946 0958, +1 (212) 555-0123, 0049 30 1234567 */
const WITH_COUNTRY = new RegExp(String.raw`(?:(?<![\p{N}+])\+|${START}00)(?!${AMOUNT})[1-9](?:${GAP}{0,3}\d){7,14}(?!\d)`, 'gu');
/** In groups, with the zero for calls within a country: 020 7946 0958, 06.12.34.56.78, (030) 1234567 */
const WITH_ZERO = new RegExp(String.raw`${START}(?!${INSIDE_AMOUNT})\(?(?=0\d{1,4}${GAP})0(?:${GAP}{0,3}\d){8,11}(?!\d)`, 'gu');
/** (212) 555-0123, 1-800-555-0123; a slash would make it a list of sizes */
const NORTH_AMERICAN = new RegExp(String.raw`${START}(?:1[\p{Zs}.-])?\(?[2-9]\d{2}\)?[\p{Zs}.‐-–-]{0,2}(?<!\d)[2-9]\d{2}[\p{Zs}.‐-–-]\d{4}(?!\d)`, 'gu');
/** 98765 43210; round numbers would make it a range of prices */
const INDIAN = new RegExp(String.raw`${START}[6-9]\d{2}(?!00)\d{2}[\p{Zs}-]\d{5}(?!\d)`, 'gu');

/** (11) 91234-5678 */
const BRAZILIAN = new RegExp(String.raw`${START}\(?[1-9]\d\)?\p{Zs}?9\d{4}[\p{Zs}-]\d{4}(?!\d)`, 'gu');

/** Dates and hours are written in groups with a zero too: 05.12.2024 10, 03.12.-05.12.2024, 08.30-10.00 11.30 */
const YEAR = /(?<!\d)\d{1,2}[.\/-](?:19|20)\d{2}(?![\d.\/-])/;
const PAIRS = /^\d{2}(?:\D+\d{2})+$/;
const FIVE_EQUAL_PAIRS = /^\d{2}(\D+)\d{2}(?:\1\d{2}){3}$/;
/** @param {string} digits */
const isTime = (digits) => YEAR.test(digits) || (PAIRS.test(digits) && !FIVE_EQUAL_PAIRS.test(digits));

/** @param {string} text */
export function withoutContacts(text) {
  return text
    .replace(EMAIL, '[e-mail]')
    .replace(WITH_COUNTRY, '[phone]')
    .replace(WITH_ZERO, (digits) => (isTime(digits) ? digits : '[phone]'))
    .replace(NORTH_AMERICAN, '[phone]')
    .replace(INDIAN, '[phone]')
    .replace(BRAZILIAN, '[phone]');
}
