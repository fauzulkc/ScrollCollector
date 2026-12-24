/** X. It serves two kinds of pages side by side: the one built in 2026 and the one before it. */
import { identityOfText, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { countPosts, partsOf, pictureAt, withQuote } from './parts.js';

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
    const name = own(NAME);
    const author = textOf(name);
    const profile = /** @type {HTMLAnchorElement|null|undefined} */ (name?.closest('a[href]') ?? name?.querySelector('a[href]'));
    const address = addressOf(post, profile);
    // Every post here has an author and an address. Without both, the page is not done with it yet.
    if (!text || (!author && !address)) return null;
    return {
      ...address ?? identityOfText(text, author),
      author,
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
