/** What the panel says about the people who wrote the posts. Pure. */
import { foldForSearch } from '../../lib/text.js';
import { siteName } from '../format.js';

/** A letter of a script that runs from right to left. */
const RUNS_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** A name inside a sentence. One that runs the other way must not turn around what stands beside it. @param {string} name */
export const insideSentence = (name) => (RUNS_LEFT.test(name) ? `\u2068${name}\u2069` : name);

/**
 * @typedef {object} Person
 * @property {string} name    as in the newest post
 * @property {string} site
 * @property {string} which   which one it is, where two people have one name on one site
 * @property {string} words   what a search looks at
 */

/** @param {import('../view.js').Study} study @returns {Map<string, Person>} by key */
export function peopleIn({ posts, authors, newestFirst }) {
  /** @type {Map<string, Person>} */
  const people = new Map();
  /** Whose name on which site it is. @type {Map<string, string[]>} */
  const keysOfName = new Map();
  for (const position of newestFirst) {
    const { author: name, site } = posts[position];
    const key = authors[position];
    if (!name || people.has(key)) continue;
    const folded = foldForSearch(name);
    people.set(key, { name, site, which: '', words: `${folded} ${foldForSearch(siteName(site))}` });
    keysOfName.set(`${site} ${folded}`, [...(keysOfName.get(`${site} ${folded}`) ?? []), key]);
  }
  for (const key of [...keysOfName.values()].filter((keys) => keys.length > 1).flat()) {
    const person = /** @type {Person} */ (people.get(key));
    person.which = endOf(key);
    person.words += ` ${foldForSearch(person.which)}`;
  }
  return people;
}

/** The end of a profile address: "ada-kim-7f3a". @param {string} key   the address, or the site and the name when no address is known */
function endOf(key) {
  if (!/^https?:/.test(key)) return 'profile not known';
  const end = key.replace(/\/+$/, '').split('/').at(-1) ?? '';
  try {
    return decodeURIComponent(end);
  } catch {
    return end; // a stray percent sign
  }
}
