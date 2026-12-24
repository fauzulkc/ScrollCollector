/** What a person typed into a box, the way it is stored, or the reason why it cannot be. Pure. */
import { cleanUrl } from '../../lib/identity.js';
import { normalizeHost } from '../../lib/sites.js';

/** @typedef {{ value: string, problem?: undefined } | { value?: undefined, problem: string }} Entry */

/** @param {string} text @returns {Entry} */
export function readAuthor(text) {
  if (!text) return { problem: 'Type the name of an author first.' };
  if (/^(?:https?:\/\/|www\.)/i.test(text)) return { problem: 'This is an address. Type the name of the author, or add the address to the ignored links.' };
  return { value: text };
}

/** @param {string} text @returns {Entry} */
export function readSite(text) {
  const host = normalizeHost(text);
  return host ? { value: host } : { problem: 'This is not the address of a website. Type it like example.com.' };
}

/** @param {string} text @returns {Entry} */
export function readWord(text) {
  if (!text) return { problem: 'Type a word or a phrase first.' };
  if (/[,;]/.test(text)) return { problem: 'Add one word or phrase at a time, without commas.' };
  return { value: text };
}

/** @param {string} text @returns {Entry} */
export function readLink(text) {
  const link = cleanUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  const site = normalizeHost(link);
  if (!site) return { problem: 'This is not a link. Copy the whole address, for example https://example.com/a-post.' };
  const { pathname, search } = new URL(link);
  return pathname === '/' && !search ? { problem: `This is a whole website. Add ${site} to the ignored sites instead.` } : { value: link };
}
