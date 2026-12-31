/** What the readers of several sites have in common. */
import { identityOfUrl } from '../../lib/identity.js';
import { isTyped } from '../closed.js';

/**
 * The parts of a post, without what somebody is typing in it, and without those that belong to others.
 * @param {Element} post
 * @param {string} selector
 * @param {string} [others]   a quoted post, the comments
 */
export function partsOf(post, selector, others = '') {
  return Array.from(post.querySelectorAll(selector)).filter((part) => !(others && part.closest(others)) && !isTyped(part));
}

/**
 * Whose words are whose: words stand below the name of the person who wrote them. The first section is the post, the
 * second one the post it shares.
 * @param {Element[]} parts   names and words, in the order a person reads them
 * @param {string} name   selector of the names among them
 * @returns {{ name?: Element, words?: Element }[]}
 */
export function sectionsOf(parts, name) {
  /** @type {{ name?: Element, words?: Element }[]} */
  const sections = [];
  for (const part of parts) {
    const section = sections.at(-1);
    if (part.matches(name)) {
      if (!section?.name?.contains(part)) sections.push({ name: part });
    } else if (section) section.words ??= part;
    else sections.push({ words: part });
  }
  return sections;
}

/**
 * What somebody wrote, followed by the post they share. The other person's words stay a quote with that person's name.
 * @param {string} words   may be empty
 * @param {string} quoted   may be empty
 * @param {string} author   of the quoted words, '' when unknown
 */
export function withQuote(words, quoted, author) {
  const quote = quoted && `“${quoted}”${author && ` (${author})`}`;
  return [words, quote].filter(Boolean).join('\n\n');
}

/** Whether a person reads `part` after `other`, or as something in it. @param {Element} part @param {Element} other */
export function isBelow(part, other) {
  return Boolean(other.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** The address of a picture, or of the still of a video. @param {Element|null|undefined} picture */
export function pictureAt(picture) {
  return picture?.getAttribute('poster') ?? picture?.getAttribute('src') ?? '';
}

/** How many different posts these links lead to. @param {Document} root @param {string} selector */
export function countPosts(root, selector) {
  const links = /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll(selector));
  return new Set(Array.from(links, (link) => identityOfUrl(link.href)?.key)).size;
}
