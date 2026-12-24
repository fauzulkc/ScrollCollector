/**
 * LinkedIn. It serves two kinds of feeds: the one of 2026, whose parts have roles and test names, and the one before
 * it, whose parts have readable class names. A job listing is a post, too; its author is the company.
 */
import { identityOfText, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { partsOf, pictureAt, sectionsOf, withQuote } from './parts.js';

/** The names are the bridge's. Importing them would run it here, too, so only the type check compares them. */
/** @type {typeof import('../linkedin-bridge.js').WHICH_POST} */
const WHICH_POST = 'scrollcollector:which-post';
/** @type {typeof import('../linkedin-bridge.js').THIS_POST} */
const THIS_POST = 'scrollcollector:this-post';

const CARD = '[role="listitem"][componentkey^="update-card"]';
const JOB = '.job-card-container, [data-testid="JobsHomeFeedModuleListCollection"] a[componentkey][href*="/jobs/"], a[componentkey][href*="currentJobId="]';
const PROFILE = 'a:is([href*="/in/"], [href*="/company/"], [href*="/school/"], [href*="/showcase/"])';
const AUTHOR = `.update-components-actor, [role="group"]:has(${PROFILE})`;
const WORDS = '.update-components-text, .feed-shared-text, [data-testid="expandable-text-box"]';
const COMMENTS = '[class*="comments-"], [data-testid*="commentList"]';
const PICTURE = 'img[src*="media.licdn.com/"]:not([src*="profile-"], [src*="-logo"]), video[poster]';
const AD = '[data-testid="mainFeed"] > [data-view-tracking-scope*="sponsored"], [componentkey*="sponsored"], [data-urn*="sponsored"]';
/** Below the name and the job title of its author an ad has this instead of its age. */
const AD_LINE = /^(?:Promoted|Sponsored)(?:$| by | •)/m;
const POST_NUMBER = /urn:li:(?:activity|share|ugcPost):\d+/;

/** @type {import('../site.js').PageSite} */
export const linkedin = {
  hosts: ['linkedin.com'],
  posts: `${CARD}, .feed-shared-update-v2, ${JOB}`,

  read(post, page) {
    if (post.matches(JOB)) return readJob(post);
    const [own, shared] = sectionsOf(partsOf(post, `${AUTHOR}, ${WORDS}`, COMMENTS), AUTHOR);
    const text = withQuote(textOf(own?.words), textOf(shared?.words), nameIn(shared?.name));
    if (!text) return null;
    const author = nameIn(own.name);
    return {
      ...addressOf(post, page) ?? identityOfText(text, author),
      author,
      authorUrl: addressOfPerson(own.name),
      text,
      ad: Boolean(post.closest(AD) ?? post.querySelector(AD)) || AD_LINE.test(textOf(own.name)),
      image: pictureAt(partsOf(post, PICTURE, COMMENTS)[0])
    };
  },

  looksFull: (root) => root.querySelectorAll('[data-testid="mainFeed"] [role="listitem"], [data-id^="urn:li:activity:"]').length >= 3
};

/** The link around the picture has no words. @param {Element|undefined} author */
function linkOf(author) {
  const links = /** @type {HTMLAnchorElement[]} */ (Array.from(author?.querySelectorAll(PROFILE) ?? []));
  return links.find((link) => textOf(link));
}

/** Below the name stand a badge, a job title and the age of the post. @param {Element|undefined} author */
function nameIn(author) {
  const link = linkOf(author);
  return textOf(link?.querySelector('.update-components-actor__title [aria-hidden="true"]') ?? link).split('\n')[0];
}

/** @param {Element|undefined} author */
function addressOfPerson(author) {
  const link = linkOf(author);
  return link ? new URL(link.href).origin + new URL(link.href).pathname.replace(/\/(?:posts|recent-activity)\/?.*$/, '') : '';
}

/** @param {Element} post @param {Location} page */
function addressOf(post, page) {
  const number = post.matches(CARD) ? numberFromPage(post) : numberAround(post);
  if (number) return identityOfUrl(`https://www.linkedin.com/feed/update/${number}/`);
  const token = post.getAttribute('componentkey') ?? '';
  // The page of one post shows it as such a card, too.
  if (token.includes('FeedType_FEED_DETAIL')) return identityOfUrl(page.href);
  const name = /^update-card-(?:focus)?(.+?)(?:FeedType_.*)?$/.exec(token)?.[1];
  return name ? { key: `li:card:${name}`, url: '' } : null;
}

/** Older cards carry the number of their post, on themselves or around them. @param {Element} post */
function numberAround(post) {
  const holder = post.closest('[data-urn*=":li:"], [data-id*=":li:"]');
  return POST_NUMBER.exec(`${holder?.getAttribute('data-urn')} ${holder?.getAttribute('data-id')}`)?.[0] ?? '';
}

/** Cards of the new feed do not: content/linkedin-bridge.js looks it up, and answers at once. @param {Element} post */
function numberFromPage(post) {
  let number = '';
  const listen = (/** @type {Event} */ event) => {
    number = POST_NUMBER.exec(String(/** @type {CustomEvent} */ (event).detail))?.[0] ?? '';
  };
  post.addEventListener(THIS_POST, listen);
  post.dispatchEvent(new CustomEvent(WHICH_POST));
  post.removeEventListener(THIS_POST, listen);
  return number;
}

/**
 * A line for the title, one or two for the company and the place, then the age and labels. Most listings have the
 * label Promoted. They are what a person looks for on that page, so they do not count as ads.
 * @param {Element} card
 * @returns {import('../site.js').PostParts|null}
 */
function readJob(card) {
  const [title, ...lines] = textOf(card).split('\n').filter(Boolean);
  const [company, place] = lines.flatMap((line) => line.split(' • '));
  const link = card.closest('a') ?? /** @type {HTMLAnchorElement|null} */ (card.querySelector('a[href*="/jobs/"]'));
  const identity = link && identityOfUrl(link.href);
  if (!identity || !company) return null;
  return { ...identity, author: company, authorUrl: '', text: [title, place].filter(Boolean).join('\n'), ad: false, image: '' };
}
