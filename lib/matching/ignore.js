/**
 * The ignore lists, compiled once per change of settings: the worker applies them before a post is read, the panel
 * to what it shows. Pure.
 */
import { identityOfUrl, typedAddress } from '../identity.js';
import { isWithin, siteMeantBy } from '../sites.js';
import { foldForSearch, wordFinder } from '../text.js';

/** @typedef {import('../collection/database.js').Post} Post */
/** @typedef {Pick<Post, 'key'|'author'|'authorUrl'|'site'|'url'|'text'>} Judged */
/** @typedef {''|'author'|'site'|'link'|'word'} Reason */
/** @typedef {{ reasonOf: (post: Judged) => Reason, isIgnoredTopic: (topic: string|null) => boolean }} IgnoreRules */

/**
 * @param {import('../settings/settings.js').Ignored} ignored
 * @returns {IgnoreRules}
 */
export function compileIgnoreRules(ignored) {
  const authors = new Set(ignored.authors.map(foldForSearch));
  const topics = new Set(ignored.topics);
  const links = linkNames(ignored.links);
  const hasIgnoredWord = wordFinder(ignored.words);

  /** @param {Judged} post @returns {Reason} */
  const findReason = (post) => {
    if (post.author && authors.has(foldForSearch(post.author))) return 'author';
    if (ignored.sites.length) {
      const host = siteMeantBy(post.url);
      if (ignored.sites.some((site) => isWithin(post.site, site) || isWithin(host, site))) return 'site';
    }
    if (links.size && (links.has(post.key) || isCovered(post.url, links) || isCovered(post.authorUrl, links))) return 'link';
    return hasIgnoredWord(post.text) ? 'word' : '';
  };
  /** The panel asks about all posts again whenever one is added. @type {WeakMap<Judged, Reason>} */
  const known = new WeakMap();
  return {
    reasonOf(post) {
      let reason = known.get(post);
      if (reason === undefined) {
        reason = findReason(post);
        known.set(post, reason);
      }
      return reason;
    },
    isIgnoredTopic: (topic) => topic !== null && topics.has(topic)
  };
}

/** What the ignored links are recognised by: the address, and the key of the post it leads to. @param {string[]} typed */
function linkNames(typed) {
  const names = new Set();
  for (const link of typed) {
    const address = typedAddress(link);
    if (!address) continue;
    names.add(plainAddress(address));
    const post = identityOfUrl(address);
    if (post) names.add(post.key).add(plainAddress(post.url));
  }
  return names;
}

/** A clean address without what does not matter: https, 'www', capitals, a slash at the end. @param {string} address */
function plainAddress(address) {
  const path = address.replace(/^https?:\/\/[^/?]*/, '');
  return `${siteMeantBy(address)}${path}`.toLowerCase().replace(/\/$/, '');
}

/** An ignored link covers the address itself and everything below it. @param {string} address @param {Set<string>} links */
function isCovered(address, links) {
  const plain = plainAddress(address);
  return [...plain.matchAll(/[/?&#]|$/g)].some(({ index }) => links.has(plain.slice(0, index)));
}
