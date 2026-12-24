/** Facebook. Its class names change every week; what is used here are the names it gives to the parts of a post. */
import { identityOfText, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { partsOf, pictureAt, sectionsOf, withQuote } from './x.js';

const POST = '[aria-posinset]:not([role]), [role="article"]';
const NAME = '[data-ad-rendering-role="profile_name"], :is(h2, h3, h4):has(a[href])';
const WORDS = '[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]';
/** Inside a post is an article a comment, or the post it shares. Only a post has its words in a named place. */
const COMMENT = `:is([role="article"], [aria-posinset]) [role="article"]:not(:has(${WORDS}))`;
/** Pictures of people are in folders of their own, which end in -1. */
const PICTURE = 'img[src*="/v/t"]:not([src*="-1/"]), video[poster]';
/** Only an ad says why one sees it, and only its links carry the number of an ad. */
const AD = 'a:is([href*="/ads/about"], [href*="%2Fads%2Fabout"], [aria-label="Advertiser link"], [attributionsrc*="?eid="])';
const POST_ADDRESS = /\/posts\/|\/permalink|[?&]story_fbid=/;

/** @typedef {ReturnType<typeof sectionsOf>[number]} Section */

/** @type {import('../site.js').PageSite} */
export const facebook = {
  hosts: ['facebook.com'],
  posts: POST,

  read(post) {
    // What is inside a post belongs to it. In a form is the preview of a post that somebody is writing.
    if (post.parentElement?.closest(`${POST}, form`)) return null;
    const [own, shared] = sectionsOf(partsOf(post, `${NAME}, ${WORDS}`, COMMENT), NAME);
    const text = withQuote(textOf(own?.words), textOf(shared?.words), textOf(personIn(post, shared)));
    if (!text) return null;
    const person = personIn(post, own);
    const author = textOf(person);
    return {
      // Two people can pass on the same post without a word of their own: the name keeps them apart.
      ...addressOf(post, shared) ?? identityOfText(`${author}\n${text}`),
      author,
      authorUrl: addressOfPerson(person),
      text,
      ad: Boolean(post.querySelector(AD)),
      image: pictureAt(partsOf(post, PICTURE, COMMENT)[0])
    };
  },

  /** Every link of a post carries a mark of that post, whatever the page is built like. The pages with videos only are not read. */
  looksFull(root) {
    const links = /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('a[href*="__cft__"]'));
    const marks = new Set(Array.from(links, (link) => new URL(link.href).searchParams.get('__cft__[0]')));
    return marks.size >= 3 && !/^\/(?:watch|reel)/.test(root.location.pathname);
  }
};

/** Whether a person reads `part` after `other`, or as something in it. @param {Element} part @param {Element} other */
function isBelow(part, other) {
  return Boolean(other.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** At the top of a post in a group can stand the name of the group. Then the person who wrote it follows, above the words. @param {Element} post @param {Section|undefined} section */
function personIn(post, section) {
  const link = /** @type {HTMLAnchorElement|null|undefined} */ (section?.name?.querySelector('a[href]'));
  if (!section?.name || !link?.href.includes('/groups/')) return link;
  const { name, words } = section;
  const members = /** @type {HTMLAnchorElement[]} */ (partsOf(post, 'a[href*="/groups/"][href*="/user/"]', COMMENT));
  return members.find((member) => textOf(member) && isBelow(member, name) && words && isBelow(words, member)) ?? link;
}

/** A group has an address of its own for each member, which ends in the number of that person. @param {HTMLAnchorElement|null|undefined} person */
function addressOfPerson(person) {
  if (!person) return '';
  const { origin, pathname, searchParams } = new URL(person.href);
  const number = /\/user\/(\d+)/.exec(pathname)?.[1] ?? searchParams.get('id');
  return number ? `${origin}/profile.php?id=${number}` : origin + pathname;
}

/**
 * The age of a post is a link to it, which is empty in the home feed. Its photo or video has a number wherever the
 * post is shown, so that number is its name if there is one, unless the photo belongs to a post that is shared.
 * @param {Element} post
 * @param {Section|undefined} shared
 */
function addressOf(post, shared) {
  const links = /** @type {HTMLAnchorElement[]} */ (partsOf(post, 'a[href]:not([href^="?"], [href^="#"])', `${COMMENT}, ${WORDS}`));
  const age = links.find((link) => POST_ADDRESS.test(link.href) && !(shared?.name && isBelow(link, shared.name)));
  const own = age ? identityOfUrl(age.href) : null;
  const picture = shared ? null : links.filter((link) => !POST_ADDRESS.test(link.href)).map((link) => identityOfUrl(link.href)).find(Boolean);
  return picture ? { key: picture.key, url: own?.url ?? picture.url } : own;
}
