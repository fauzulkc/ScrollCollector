/**
 * GitHub. A repository is a post of its owner: its name and its description. Issues, pull requests, discussions and
 * releases are posts, too. Lists show them as cards; on its own page a post is the whole page. A README is no post.
 * Only what everybody can read is taken: nothing of a private repository, and no release that is still a draft.
 */
import { identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { partsOf } from './parts.js';

const RESULT = '[data-testid="results-list"] > *';
const CARD = `article:not(.markdown-body, :has(article)), ${RESULT}, li.Box-row, li[itemprop="owns"], li:has([data-testid$="listitem-title-link"]), section[aria-labelledby]:has(> * .markdown-body)`;
const TITLE = '.search-title a, :is(h1, h2, h3, h4) a, a[itemprop~="codeRepository"], a[href*="/releases/tag/"]';
const DESCRIPTION = '.markdown-body, h3 + [class*="Content"], p';
const AUTHOR = '[data-testid="author-filter-link"], a.author, a[aria-label$="(author)"], li:has(> [data-testid="github-avatar"]) > a, li:has(> [data-testid="github-avatar"]):not(:has(> a))';
/**
 * Where the words of a post and its author stand on its own page. The comments below it are built in the same way. While
 * somebody changes a post its words are hidden or gone, and there is no post.
 * @type {Record<string, { words: string, author: string }>}
 */
const OWN = {
  issues: { words: '[data-testid="issue-body-viewer"] .markdown-body', author: '[data-testid="issue-body-header-author"]' },
  pull: { words: '[id^="pullrequest-"] .edit-comment-hide .markdown-body', author: '[id^="pullrequest-"] a.author' },
  discussions: { words: '[id^="discussion-"] .edit-comment-hide .markdown-body', author: '[id^="discussion-"] .timeline-comment-header-text a' },
  releases: { words: '.Box-body > .markdown-body', author: '' }
};
const LABEL = '.Label, [class*="Label-Label"]';
/** What the label of a repository says when not everybody can read it. */
const PRIVATE = /^(?:Private|Internal)\b/;

/** @type {import('../site.js').PageSite} */
export const github = {
  hosts: ['github.com'],
  posts: `main, ${CARD}`,
  read: (post, page) => (isPrivate(page) ? null : post.matches('main') ? readPage(post, page) : readCard(post)),

  looksFull(root) {
    if (!/^\/(?:trending|explore|search|topics\/.)/.test(root.location.pathname)) return false;
    const links = /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('main a[href]'));
    return Array.from(links).filter((link) => identityOfUrl(link.href)).length >= 10;
  }
};

/** @param {Element} card @returns {import('../site.js').PostParts|null} */
function readCard(card) {
  const links = /** @type {HTMLAnchorElement[]} */ (partsOf(card, TITLE, '.markdown-body')).map((link) => ({ link, identity: identityOfUrl(link.href) }));
  // The owner, or the repository of an issue, may be named before the post itself. "Read more" may follow it.
  const identity = links.map((link) => link.identity).filter(Boolean).at(-1);
  if (!identity || (namesOf(identity).kind === '' && isMarkedPrivate(card))) return null;
  const title = links.filter((link) => link.identity?.key === identity.key).map(({ link }) => textOf(link)).find(Boolean) ?? '';
  const words = partsOf(card, DESCRIPTION).map((part) => textOf(part)).find(Boolean) ?? '';
  return postOf(identity, title, words, textOf(partsOf(card, AUTHOR)[0]), card);
}

/** The post a page is about. @param {Element} main @param {Location} page @returns {import('../site.js').PostParts|null} */
function readPage(main, page) {
  const identity = identityOfUrl(page.href);
  if (!identity) return null;
  const { kind } = namesOf(identity);
  if (!kind) {
    const isHere = partsOf(main, '[itemprop="name"] a').some((link) => identityOfUrl(/** @type {HTMLAnchorElement} */ (link).href)?.key === identity.key);
    // "About" is in the page twice, for wide and for narrow windows; one of them is hidden.
    const about = partsOf(main, 'h2 + p', '.markdown-body').map((part) => textOf(part)).find(Boolean) ?? '';
    return isHere ? postOf(identity, '', about, '', main) : null;
  }
  const own = OWN[kind];
  const title = textOf(partsOf(main, 'h1', '.markdown-body')[0], { without: 'h1 > span:not(:first-child)' });
  const words = textOf(partsOf(main, own.words)[0]);
  return title && words ? postOf(identity, title, words, own.author && textOf(partsOf(main, own.author)[0]), main) : null;
}

/**
 * @param {import('../../lib/identity.js').Identity} identity
 * @param {string} title   of an issue or a release; a repository has a name instead
 * @param {string} words
 * @param {string} writer   '' when it is the owner of the repository
 * @param {Element} post
 * @returns {import('../site.js').PostParts|null}
 */
function postOf(identity, title, words, writer, post) {
  const { owner, name, kind } = namesOf(identity);
  const isDraft = kind === 'releases' && labelsIn(post).includes('Draft');
  if (isDraft || (kind && !canBeReadByAll(identity))) return null;
  const author = !kind || kind === 'releases' ? owner : writer;
  const heading = !kind ? `${owner}/${name}` : kind === 'releases' ? `${owner}/${name} ${title}` : title;
  return {
    ...identity,
    author,
    authorUrl: /^[\w-]+$/.test(author) ? `https://github.com/${author}` : '',
    text: [heading, words].filter(Boolean).join('\n\n'),
    ad: false,
    image: partsOf(post, 'img[src^="https://repository-images.githubusercontent.com/"]')[0]?.getAttribute('src') ?? ''
  };
}

/** @param {import('../../lib/identity.js').Identity} identity   its kind is '' for a repository, else 'issues', 'pull' … */
function namesOf({ url }) {
  const [owner, name, kind = ''] = new URL(url).pathname.slice(1).split('/');
  return { owner, name, kind };
}

/** The labels beside the names in a part of the page. @param {ParentNode|null} part */
const labelsIn = (part) => Array.from(part?.querySelectorAll(LABEL) ?? [], (label) => label.textContent?.trim() ?? '');

/** Whether a card shows a repository that not everybody can read. @param {Element} card */
const isMarkedPrivate = (card) => labelsIn(card).some((label) => PRIVATE.test(label)) || card.querySelector('.octicon-lock') !== null;

/** What the head of a page says about its repository, '' when it says nothing. @param {'nwo'|'public'} what   nwo is its name with its owner */
const headSays = (what) => document.head.querySelector(`meta[name="octolytics-dimension-repository_${what}"]`)?.getAttribute('content') ?? '';

/** Whether the head of the page says that everybody can read the repository of a post. @param {import('../../lib/identity.js').Identity} identity */
function isSaidToBePublic(identity) {
  const { owner, name } = namesOf(identity);
  return headSays('public') === 'true' && headSays('nwo').toLowerCase() === `${owner}/${name}`.toLowerCase();
}

/** Whether the page belongs to a repository that not everybody can read: its head says so, or a label beside its name. @param {Location} page */
function isPrivate(page) {
  if (headSays('public') === 'false') return true;
  const repository = identityOfUrl(page.origin + page.pathname.split('/', 3).join('/'));
  if (!repository || isSaidToBePublic(repository)) return false;
  const isNamedIn = (/** @type {Element|null} */ part) => Array.from(part?.querySelectorAll('a') ?? []).some((link) => identityOfUrl(link.href)?.key === repository.key);
  return Array.from(document.querySelectorAll(LABEL)).some((label) => PRIVATE.test(label.textContent?.trim() ?? '') && isNamedIn(label.parentElement));
}

/**
 * Whether everybody can read something in a repository. Only the pages of that repository say so: a list from many of them
 * does not tell the private ones from the others. Who has no account sees no private ones.
 * @param {import('../../lib/identity.js').Identity} identity
 */
function canBeReadByAll(identity) {
  return isSaidToBePublic(identity) || (!document.body.matches('.logged-in') && document.head.querySelector('meta[name="user-login"]:not([content=""])') === null);
}
