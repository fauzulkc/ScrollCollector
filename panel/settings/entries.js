/** What a person typed into a box, the way it is stored, or the reason why it cannot be. Pure. */
import { typedAddress } from '../../lib/identity.js';
import { isWord, NO_WORD } from '../../lib/settings/changes.js';
import { isSharedEnding, siteMeantBy } from '../../lib/sites.js';

/** @typedef {{ value: string, problem?: undefined } | { value?: undefined, problem: string }} Entry */

/** @param {string} text @returns {Entry} */
export function readAuthor(text) {
  if (!text) return { problem: 'Type the name of an author first.' };
  if (/^(?:https?:\/\/|www\.)/i.test(text)) return { problem: 'This is an address. Type the name of the author, or add the address to the ignored links.' };
  return { value: text };
}

/** @param {string} text @returns {Entry} */
export function readSite(text) {
  if (/^[^\s/:]+@[^\s/]+$/.test(text)) return { problem: 'This is an e-mail address. Type the address of the website, like example.com.' };
  const host = siteMeantBy(text);
  if (isSharedEnding(host)) return { problem: `Many websites end with ${host}. Type the whole address, like example.${host}.` };
  return host ? { value: host } : { problem: 'This is not the address of a website. Type it like example.com.' };
}

/** @param {string} text @returns {Entry} */
export function readWord(text) {
  if (!text) return { problem: 'Type a word or a phrase first.' };
  if (/[,;]/.test(text)) return { problem: 'Add one word or phrase at a time, without commas.' };
  return isWord(text) ? { value: text } : { problem: NO_WORD };
}

/** @param {string} text @returns {Entry} */
export function readLink(text) {
  const link = typedAddress(text);
  if (!link) return { problem: 'This is not a link. Copy the whole address, for example https://example.com/a-post.' };
  const { pathname, search } = new URL(link);
  return pathname === '/' && !search ? { problem: `This is a whole website. Add ${siteMeantBy(link)} to the ignored sites instead.` } : { value: link };
}
