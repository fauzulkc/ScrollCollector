/**
 * X. It serves two kinds of pages side by side: the one built in 2026 and the one before it.
 * The functions below the site are used for the other sites, too.
 */
import { identityOfText, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';

/** The post a page of the new kind is about: unlike the posts of a list, its parts have no names. */
const OPENED = '[data-navigation-stop]:not([data-href])';
const QUOTE = '[data-slot="embedded-tweet-frame"], [role="link"]:has([data-testid="User-Name"])';
const NAME = `[id$="-author"] [dir="auto"], [data-testid="User-Name"] > :first-child, ${OPENED} a > [dir="auto"]`;
const WORDS = `[id$="-text"], [data-testid="tweetText"], ${OPENED} [dir="auto"][lang]`;
const PICTURE = 'img[src*="pbs.twimg.com/"]:not([src*="/profile_images/"]), video[poster]';

/** @type {import('../site.js').PageSite} */
export const x = {
  hosts: ['x.com', 'twitter.com'],
  posts: '[data-navigation-stop]:not([role="link"]):has(> article), article[data-testid="tweet"]',

  read(post) {
    const own = (/** @type {string} */ selector) => partsOf(post, selector, QUOTE)[0];
    const quote = post.querySelector(QUOTE);
    const text = withQuote(textOf(own(WORDS)), textOf(quotedWords(quote)), textOf(quotedName(quote)));
    if (!text) return null;
    const name = own(NAME);
    const profile = /** @type {HTMLAnchorElement|null|undefined} */ (name?.closest('a[href]') ?? name?.querySelector('a[href]'));
    return {
      ...addressOf(post, profile) ?? identityOfText(text),
      author: textOf(name),
      authorUrl: profile?.href ?? '',
      text,
      ad: Boolean(own('[id$="-promoted"]') ?? post.closest('[data-testid="placementTracking"]')),
      image: pictureAt(own(PICTURE) ?? post.querySelector(PICTURE))
    };
  },

  // The page with the pictures of a person is full of links to posts, too, and shows none.
  looksFull: (root) => countPosts(root, 'a[href*="/status/"]:not([href*="/photo/"], [href*="/video/"])') >= 3
};

/** A quoted post can quote another one, which is not read. @param {Element|null} quote */
function quotedWords(quote) {
  return Array.from(quote?.querySelectorAll('[data-testid="tweetText"], [dir="auto"][lang]') ?? []).find((part) => part.closest('[role="link"]') === quote);
}

/** @param {Element|null} quote */
function quotedName(quote) {
  return quote?.querySelector('[data-testid="User-Name"] > :first-child, [dir="auto"]:not([lang])');
}

/** A post can show the video of somebody else, with a link to where it is from. @param {Element} post @param {HTMLAnchorElement|null|undefined} profile */
function addressOf(post, profile) {
  const links = /** @type {HTMLAnchorElement[]} */ (partsOf(post, 'a[href*="/status/"]', `${QUOTE}, ${WORDS}`));
  const link = links.find((candidate) => candidate.href.startsWith(`${profile?.href}/status/`));
  return link ? identityOfUrl(link.href) : null;
}

/** The parts of a post, without those that belong to others: a quoted post, the comments. @param {Element} post @param {string} selector @param {string} others */
export function partsOf(post, selector, others) {
  return Array.from(post.querySelectorAll(selector)).filter((part) => !part.closest(others));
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

/** The address of a picture, or of the still of a video. @param {Element|null|undefined} picture */
export function pictureAt(picture) {
  return picture?.getAttribute('poster') ?? picture?.getAttribute('src') ?? '';
}

/** How many different posts these links lead to. @param {Document} root @param {string} selector */
export function countPosts(root, selector) {
  const links = /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll(selector));
  return new Set(Array.from(links, (link) => identityOfUrl(link.href)?.key)).size;
}
