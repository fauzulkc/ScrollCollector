/** Takes e-mail addresses and phone numbers out of a text before a cloud service gets it. Pure. */

/** The part before the @ has at most 64 characters. Without that limit a long text without spaces takes half a second. */
const EMAIL = /[\p{L}\p{N}._%+'-]{1,64}@(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}/gu;

/** What people write between the digits of a phone number. A comma is not among them: it belongs to amounts. */
const GAP = String.raw`[\p{Zs}().\/‐-–-]`;
/** Mobile-01712345678: after such a word, or a word that is not in Latin letters, a hyphen does not belong to an id. */
const LABEL = String.raw`(?:(?<![\p{L}\p{N}_\/.=-])(?:tel|ph|phone|mob|mobile|cell|call|contact|whatsapp|no|number)|[^\P{Alphabetic}\p{Script=Latin}])[.:]?\p{Zs}?-`;
/**
 * Not in the middle of a word, an address, an amount or a time. Only Latin letters count as a word here: ids and
 * addresses are made of them, and many other scripts put no space between a word and a number.
 */
const START = String.raw`(?:(?<![\p{Script=Latin}\p{N}_\/-])(?<!\p{N}[.,:])|(?<=${LABEL}))`;
/** 10 000 000, and the place in 10 000 000 000 where a number with a zero seems to begin */
const AMOUNT = String.raw`\d{1,3}(?:[\p{Zs}.]\d{3}){2}(?!${GAP}?\d)`;
const INSIDE_AMOUNT = String.raw`(?<=\d\p{Zs})\d{3}(?:\p{Zs}\d{3})+(?!\d)`;

/** +44 20 7946 0958, +1 (212) 555-0123, 0049 30 1234567 */
const WITH_COUNTRY = new RegExp(String.raw`(?:(?<![\p{N}+])\+|${START}00)(?!${AMOUNT})[1-9](?:${GAP}{0,3}\d){7,14}(?!\d)`, 'giu');
/** In groups, with the zero for calls within a country: 020 7946 0958, 06.12.34.56.78, (030) 1234567 */
const WITH_ZERO = new RegExp(String.raw`${START}(?!${INSIDE_AMOUNT})\(?(?=0\d{1,4}${GAP})0(?:${GAP}{0,3}\d){8,11}(?!\d)`, 'giu');
/** (212) 555-0123, 1-800-555-0123; a slash would make it a list of sizes */
const NORTH_AMERICAN = new RegExp(String.raw`${START}(?:1[\p{Zs}.-])?\(?[2-9]\d{2}\)?[\p{Zs}.‐-–-]{0,2}(?<!\d)[2-9]\d{2}[\p{Zs}.‐-–-]\d{4}(?!\d)`, 'giu');
/** 98765 43210; round numbers would make it a range of prices */
const INDIAN = new RegExp(String.raw`${START}[6-9]\d{2}(?!00)\d{2}[\p{Zs}-]\d{5}(?!\d)`, 'giu');

/** (11) 91234-5678 */
const BRAZILIAN = new RegExp(String.raw`${START}\(?[1-9]\d\)?\p{Zs}?9\d{4}[\p{Zs}-]\d{4}(?!\d)`, 'giu');

/** ০১৭১২-৩৪৫৬৭৮ */
const BANGLADESHI = new RegExp(String.raw`${START}০১[৩-৯](?:[\p{Zs}-]?[০-৯]){8}(?!\p{Nd})`, 'giu');

/** wa.me/8801712345678, whatsapp.com/send?phone=8801712345678 */
const IN_LINK = /(?<=(?:wa\.me\/|[?&]phone=)(?:%2B)?)\+?\d{8,15}(?!\d)/giu;

/** 01712345678, 9876543210, 91-9876543210, and ০১৭১২৩৪৫৬৭৮ in any other script. A round number is an amount. */
const RUN = String.raw`(?:\d{1,3}-)?(?:0\d{8,11}|\d{10,13}(?<!0000)|(?=\d*[^\P{Nd}\d])\p{Nd}{9,13})(?!\p{Nd})`;
/** A book has as many digits: ISBN 0306406152, or 9783161484100, and no phone number begins like that one. */
const NO_BOOK = String.raw`(?<!ISBN(?:-1[03])?:?\p{Zs}?)(?!97[89]-?\d{10}(?!\d))`;
/**
 * Digits without a sign between them may be an id or an amount, and only what stands beside them tells. In doubt they are
 * blanked: an order number is no loss, somebody's phone number is. Several can be joined: 01712345678/01812345678
 */
const UNBROKEN = new RegExp(String.raw`(?:${START}|(?<=\[phone\][,\/-]))(?<![=#\p{Sc}])${NO_BOOK}\+?${RUN}(?:[,\/-]\+?${RUN})*(?![\p{Script=Latin}\p{N}\p{Sc}]|[.,:]\p{N})`, 'giu');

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
    .replace(BRAZILIAN, '[phone]')
    .replace(BANGLADESHI, '[phone]')
    .replace(IN_LINK, '[phone]')
    .replace(UNBROKEN, '[phone]');
}
