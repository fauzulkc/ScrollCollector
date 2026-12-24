/** Medium. In a list a story is its title and its subtitle; on its own page it is the whole text. */
import { identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { partsOf } from './parts.js';

const PREVIEW = '[data-testid="post-preview"]';
const PARAGRAPH = '.pw-post-body-paragraph, [data-selectable-paragraph]';
const WORDS = `.pw-subtitle-paragraph, ${PARAGRAPH}`;

/** @type {import('../site.js').PageSite} */
export const medium = {
  hosts: ['medium.com'],
  posts: `article, ${PREVIEW}`,

  read(post, page) {
    // Below a story stand previews of others.
    const own = (/** @type {string} */ selector) => partsOf(post, selector).filter((part) => part.closest(`article, ${PREVIEW}`) === post);
    const isWhole = own(PARAGRAPH).length > 0;
    const identity = isWhole ? identityOfUrl(page.href) : addressIn(own('a[href], [data-href]'), page);
    // The headings between the paragraphs of a story are not its title.
    const parts = isWhole ? [...own('h1').slice(0, 1), ...own(WORDS)] : own('h1, h2, h3').slice(0, 2);
    const text = Array.from(new Set(parts), (part) => textOf(part)).filter(Boolean).join('\n\n');
    if (!identity || !text) return null;
    const profiles = /** @type {HTMLAnchorElement[]} */ (own('a[href]')).filter((link) => isProfile(link) && textOf(link));
    // A publication may have an address like that of a person; it is named first.
    const author = profiles.find((link) => link.pathname.startsWith('/@')) ?? profiles[0];
    return {
      ...identity,
      author: textOf(author),
      authorUrl: author ? new URL(author.href).origin + new URL(author.href).pathname : '',
      text,
      ad: false,
      image: own('img[src]').map((picture) => picture.getAttribute('src') ?? '').find(isCover) ?? ''
    };
  },

  looksFull: (root) => new Set(Array.from(root.querySelectorAll('a[href]'), (link) => addressIn([link], root.location)?.key)).size > 5
};

/** Cards are links themselves in some lists, with their address in `data-href`. @param {Element[]} links @param {Location} page */
function addressIn(links, page) {
  for (const link of links) {
    const { href, pathname } = new URL(link.getAttribute('href') ?? link.getAttribute('data-href') ?? '', page.href);
    // The address of a reading list looks like that of a story.
    const identity = pathname.includes('/list/') ? null : identityOfUrl(href);
    if (identity) return identity;
  }
  return null;
}

/** @param {HTMLAnchorElement} link */
function isProfile(link) {
  const { hostname, pathname } = new URL(link.href);
  return /^\/@[^/]+\/?$/.test(pathname) || (hostname !== 'medium.com' && hostname.endsWith('.medium.com') && pathname === '/');
}

/** Pictures of authors are small squares. @param {string} address */
function isCover(address) {
  const width = /\/resize:fi(?:t|ll):(\d+)/.exec(address)?.[1];
  return address.startsWith('https://miro.medium.com/') && Number(width ?? 1000) > 200;
}
