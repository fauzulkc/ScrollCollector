/**
 * GitHub. A repository is a post of its owner: its name and its description. Issues, pull requests, discussions and
 * releases are posts, too. Lists show them as cards; on its own page a post is the whole page. A README is no post.
 */
import { identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';

const RESULT = '[data-testid="results-list"] > *';
const CARD = `article:not(.markdown-body, :has(article)), ${RESULT}, li.Box-row, li[itemprop="owns"], li:has([data-testid$="listitem-title-link"]), section[aria-labelledby]:has(> * .markdown-body)`;
const TITLE = '.search-title a, :is(h1, h2, h3, h4) a, a[itemprop~="codeRepository"], a[href*="/releases/tag/"]';
const DESCRIPTION = '.markdown-body, h3 + [class*="Content"], p';
const AUTHOR = '[data-testid="issue-body-header-author"], [data-testid="author-filter-link"], a.author, a[aria-label$="(author)"], li:has(> [data-testid="github-avatar"])';

/** @type {import('../site.js').PageSite} */
export const github = {
  hosts: ['github.com'],
  posts: `main, ${CARD}`,
  read: (post, page) => (post.matches('main') ? readPage(post, page) : readCard(post)),

  looksFull(root) {
    if (!/^\/(?:trending|explore|search|topics\/.)/.test(root.location.pathname)) return false;
    const links = /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('main a[href]'));
    return Array.from(links).filter((link) => identityOfUrl(link.href)).length >= 10;
  }
};

/** @param {Element} card @returns {import('../site.js').PostParts|null} */
function readCard(card) {
  const titles = /** @type {HTMLAnchorElement[]} */ (Array.from(card.querySelectorAll(TITLE)));
  // The owner, or the repository of an issue, may be named before the post itself.
  const title = titles.filter((link) => !link.closest('.markdown-body') && identityOfUrl(link.href)).at(-1);
  const description = Array.from(card.querySelectorAll(DESCRIPTION)).map((part) => textOf(part)).find(Boolean) ?? '';
  return title ? postOf(title.href, textOf(title), description, card) : null;
}

/** The post a page is about. @param {Element} main @param {Location} page @returns {import('../site.js').PostParts|null} */
function readPage(main, page) {
  const repository = /** @type {HTMLAnchorElement|null} */ (main.querySelector('[itemprop="name"] a'));
  const isRepository = repository && identityOfUrl(repository.href)?.key === identityOfUrl(page.href)?.key;
  if (isRepository) {
    // "About" is in the page twice, for wide and for narrow windows; one of them is hidden.
    const about = Array.from(main.querySelectorAll('h2 + p')).filter((part) => !part.closest('.markdown-body')).map((part) => textOf(part));
    return postOf(repository.href, '', about.find(Boolean) ?? '', main);
  }
  const title = textOf(main.querySelector('h1'), { without: 'h1 > span:not(:first-child)' });
  const words = textOf(main.querySelector('.markdown-body'));
  return title && words ? postOf(page.href, title, words, main) : null;
}

/**
 * @param {string} address
 * @param {string} title   of an issue or a release; a repository has a name instead
 * @param {string} words
 * @param {Element} post
 * @returns {import('../site.js').PostParts|null}
 */
function postOf(address, title, words, post) {
  const identity = identityOfUrl(address);
  if (!identity) return null;
  const [owner, name, kind] = new URL(identity.url).pathname.slice(1).split('/');
  const isOwners = !kind || kind === 'releases';
  const author = isOwners ? owner : textOf(post.querySelector(AUTHOR));
  const heading = !kind ? `${owner}/${name}` : kind === 'releases' ? `${owner}/${name} ${title}` : title;
  return {
    ...identity,
    author,
    authorUrl: /^[\w-]+$/.test(author) ? `https://github.com/${author}` : '',
    text: [heading, words].filter(Boolean).join('\n\n'),
    ad: false,
    image: post.querySelector('img[src^="https://repository-images.githubusercontent.com/"]')?.getAttribute('src') ?? ''
  };
}
