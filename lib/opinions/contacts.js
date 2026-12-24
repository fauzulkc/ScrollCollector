/** Takes e-mail addresses and phone numbers out of a text before a cloud service gets it. Pure. */

/** The part before the @ has at most 64 characters. Without that limit a long text without spaces takes half a second. */
const EMAIL = /[\p{L}\p{N}._%+'-]{1,64}@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;

/**
 * What stands between the digits of a phone number, invisible characters included. A comma is not among them: it belongs to
 * amounts. A slash before a zero begins the next number.
 */
const GAP = String.raw`(?!\/\p{Zs}?0)[\p{Zs}\p{Cf}().\/‐-–-]`;
/** Mobile-01712-345678: after such a word, or a word that is not in Latin letters, a hyphen does not belong to an id. */
const LABEL = String.raw`(?:tel|ph|phone|mob|mobile|cell|call|line|fax|contact|whatsapp|no|number|[^\P{Alphabetic}\p{Script=Latin}])[.:]?\p{Zs}?-`;
/** Not in the middle of a number, an address, an amount or a time. */
const BEFORE_GROUPS = String.raw`(?:(?<![\d_\/-])(?<!\d[.,:])|(?<=${LABEL}))`;
/** Not an amount, and not the digits behind a decimal point */
const BEFORE_RUN = String.raw`(?<![\d\p{Sc}])(?<!\d[.,])`;

/** 10 000 000, and the place in 10 000 000 000 where a number with a zero seems to begin */
const AMOUNT = String.raw`\d{1,3}(?:[\p{Zs}.]\d{3}){2}(?!${GAP}?\d)`;
const INSIDE_AMOUNT = String.raw`(?<=\d\p{Zs})\d{3}(?:\p{Zs}\d{3})+(?!\d)`;
/** Dates, hours and lists begin with a zero too: 05.12.2024 10:30, 08.30-10.00, 03.2019-04.2021, 01 02 03. But 03-2012-5678 is in Tokyo. */
const TIME = String.raw`0\d[\p{Zs}.\/-]+(?:\d{2}(?!\d)|(?:19|20)\d{2}(?![\d.\/]|-\d{4}(?!\d)))`;

const PAIRS = String.raw`0[1-9](?:\p{Zs}\d\d){4}`;

/** @param {string} beforeGroups @param {string} beforeRun   what has to be true of the place where a number begins */
const numbers = (beforeGroups, beforeRun) => [
  // +44 20 7946 0958, +1 (212) 555-0123, 0049 30 1234567
  String.raw`(?:(?<![\d+])\+|${beforeGroups}00)(?!${AMOUNT})[1-9](?:(?:${GAP}){0,3}\d){7,14}(?!\d)`,
  // 06 12 34 56 78, five pairs with the same sign between them, or ten
  String.raw`${beforeGroups}(?:0[1-9](?:(?:\.\d\d){4}|(?:-\d\d){4})|(?<!(?<!\d)\d\d\p{Zs})${PAIRS}(?:\p{Zs}${PAIRS})*(?!\p{Zs}\d\d(?!\d)))(?!\d)`,
  // With the zero for calls within a country: 020 7946 0958, (030) 1234567, 01712-345678
  String.raw`${beforeGroups}\(?(?!${TIME}|${INSIDE_AMOUNT})(?=0\d{1,4}${GAP})0(?:(?:${GAP}){0,3}\d){8,11}(?!\d)`,
  // 8 (912) 345-67-89, as it is written in Russia
  String.raw`${beforeGroups}8(?:${GAP}){1,2}9\d\d(?:(?:${GAP}){0,3}\d){7}(?!\d)`,
  // (212) 555-0123, 1-800-555-0123; a slash would make it a list of sizes
  String.raw`${beforeGroups}(?:1[\p{Zs}.-])?\(?[2-9]\d{2}\)?[\p{Zs}.‐-–-]{0,2}(?<!\d)[2-9]\d{2}[\p{Zs}.‐-–-]\d{4}(?!\d)`,
  // 98765 43210; round numbers would make it a range of prices
  String.raw`${beforeGroups}[6-9]\d{2}(?!00)\d{2}[\p{Zs}-]\d{5}(?!\d)`,
  // (11) 91234-5678
  String.raw`${beforeGroups}\(?[1-9]\d\)?\p{Zs}?9\d{4}[\p{Zs}-]\d{4}(?!\d)`,
  // 01712345678, 9876543210. Digits without a sign between them may as well be an id or an amount. In doubt they are blanked:
  // for the question whether a post matches, an id is no loss. A round number, or one beside a currency sign, is an amount.
  String.raw`${beforeRun}\+?(?:0\d{8,12}|[1-9]\d{8,12}(?<!0000))(?![\d\p{Sc}])`
].join('|');

/** Several numbers are often joined: 01712345678,01812-345678/02-55012345 */
const PHONES = new RegExp(`(?:${numbers(BEFORE_GROUPS, BEFORE_RUN)})(?:[.,;:\\/-](?:${numbers('', '')}))*`, 'giu');

const BOLD_DIGIT = /[\u{1D7CE}-\u{1D7FF}]/gu;
const DIGIT_OF_OTHER_SCRIPT = /[\p{Nd}&&[\u0100-\uFFFF]]/gv;

/** ৭ -> 7: in every script the ten digits follow each other. @param {string} digit */
function inAscii(digit) {
  let value = 0;
  while (/\p{Nd}/u.test(String.fromCharCode(digit.charCodeAt(0) - value - 1))) value++;
  return String(value);
}

/** @param {string} text */
export function withoutContacts(text) {
  const written = text.replace(EMAIL, '[e-mail]').replace(BOLD_DIGIT, (digit) => digit.normalize('NFKC'));
  let result = '';
  let end = 0;
  for (const { 0: phones, index } of written.replace(DIGIT_OF_OTHER_SCRIPT, inAscii).matchAll(PHONES)) {
    result += `${written.slice(end, index)}[phone]`;
    end = index + phones.length;
  }
  return result + written.slice(end);
}
