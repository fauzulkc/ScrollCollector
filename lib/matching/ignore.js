/**
 * The ignore lists, compiled once per change of settings: the worker applies them before a post is read, the panel
 * to what it shows. Pure.
 */
import { cleanUrl } from '../identity.js';
import { isWithin } from '../sites.js';
import { foldText, wordFinder } from '../text.js';

/** @typedef {import('../collection/database.js').Post} Post */
/** @typedef {{ reasonOf: (post: Pick<Post, 'author'|'authorUrl'|'site'|'url'|'text'>) => ''|'author'|'site'|'link'|'word', isIgnoredTopic: (topic: string|null) => boolean }} IgnoreRules */

/**
 * @param {import('../settings/settings.js').Ignored} ignored
 * @returns {IgnoreRules}
 */
export function compileIgnoreRules(ignored) {
  const authors = new Set(ignored.authors.map(foldText));
  const topics = new Set(ignored.topics);
  const links = ignored.links.map((link) => cleanUrl(link) || foldText(link));
  const hasIgnoredWord = wordFinder(ignored.words);
  return {
    reasonOf(post) {
      if (post.author && authors.has(foldText(post.author))) return 'author';
      if (ignored.sites.some((site) => isWithin(post.site, site))) return 'site';
      if (links.length && links.some((link) => matchesLink(post.url, link) || matchesLink(post.authorUrl, link))) return 'link';
      return ignored.words.length && hasIgnoredWord(post.text) ? 'word' : '';
    },
    isIgnoredTopic: (topic) => topic !== null && topics.has(topic)
  };
}

/** An ignored link covers the address itself and everything below it. @param {string} address @param {string} link */
function matchesLink(address, link) {
  const url = address ? cleanUrl(address) : '';
  if (!url.startsWith(link)) return false;
  return url === link || link.endsWith('/') || '/?'.includes(url.charAt(link.length));
}
