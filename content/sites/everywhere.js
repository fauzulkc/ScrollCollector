/**
 * Every other site. Nobody has described its pages, so a post is recognised by what pages have in common everywhere:
 *
 *  - a story: a headline that leads somewhere, with everything around it that belongs to no other headline;
 *  - a reply: words with their author and a date or number of their own, one of several;
 *  - an article: one title, and most of the words of the page in one place.
 *
 * On the page of an article the lists of other stories are not read, nor are the comments below it.
 */
import { cleanUrl, identityOfPage, identityOfText } from '../../lib/identity.js';
import { isWithin, normalizeHost } from '../../lib/sites.js';
import { foldText, shorten } from '../../lib/text.js';
import { fieldsInSight, hasEditor, holds, isClosed, isTyped, plainTextOf } from '../closed.js';
import { isPrivateAddress, isPrivateCard, isPrivatePage } from '../private.js';
import { NOT_TEXT, isInLine, isShown, textOf } from '../text.js';

/** @typedef {import('../site.js').PostParts} PostParts */
/** @typedef {Pick<PostParts, 'author'|'authorUrl'>} Author */
/** @typedef {{ element: Element, address: string, isMarked: boolean }} Title   isMarked: the page says that it is a title */
/**
 * @typedef {object} Article
 * @property {Element} element
 * @property {Element|null} title   null: a status that somebody has posted. Its replies are posts, those to an article are not
 * @property {Element} body
 * @property {boolean} isCertain    the page says so itself, nothing that comes later changes it
 */

const HEADING = ':is(h1, h2, h3, h4, h5, h6, [role="heading"])';
const MARKED_TITLE = 'a:is([class*="title" i], [class*="headline" i], [slot="title"], [data-testid*="title" i]), :is([class*="title" i], [class*="headline" i]) > a';
/** In a list of papers the title of an entry is no link and no heading, and the link stands with its number in the line above. */
const ENTRY_TITLE = 'dd [class*="title" i]:not(a, :has(a))';
/** What stands before a title that says what it is. */
const TITLE_LABEL = /^title:\s*/i;
/** The address of a picture or a film. */
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|mp4|webm)$/i;
/** The text of a link that is only an address. */
const ADDRESS = /^\s*(?:https?:\/\/|www\.)\S+\s*$/i;
const READ_MORE = /^\W*(?:(?:read (?:more|on|the|full)|continue reading|full (?:story|article)|more (?:about|on|info|details))\b|more\W*$)/i;
const COMMENTS = /\b(?:comments?|discuss(?:ion)?|replies|responses)\b/i;

const ARTICLE_AUTHOR = '[rel~="author"], [itemprop~="author"], [class*="author" i]:not([class*="authority" i]), [class*="byline" i]';
/** The last one is where PunBB and its children name an author. */
const MARKED_AUTHOR = `${ARTICLE_AUTHOR}, [class*="username" i], .author .fn, .hentry .vcard .fn, .postleft dt`;
const AUTHOR = `${MARKED_AUTHOR}, a:is([href*="/@"], [href*="/~"], [href*="/u/"], [href*="/user/"], [href*="/users/"], [href*="/member"], [href*="/profile"], [href*="/people/"], [href*="/author"], [href*="/by/"], [href*="/contributor"], [href*="=profile"], [href^="member.php"], [href^="profile.php"], [href*="?user/"], [href*="?members/"])`;
/** The page of a person. */
const PROFILE = /^\/(?:[@~][^/]+|(?:u|users?|members?|profiles?|people|authors?|by|contributors?)\/[^/]+(?:\/[^/]+)?)\/?$/i;
/** The same in a program that lies in a folder of its site, or that has one file for everything. */
const PROFILE_OF_PROGRAM = /^(?:\/[^/?]+){0,2}\/(?:(?:index\.php\?\/?)?(?:u|users?|members?|profiles?)\/[^/?]+(?:\/[^/?]+)?\/?$|(?:member(?:list)?|profile|user)(?:\.php|\/)?\?|[^/?]*\?(?:.*[&;])?action=profile\b)/i;
/** What people belong to, and what they are given for their posts. */
const GROUP = /^(?:\/[^/]+){0,2}\/(?:(?:g|groups|ranks?)\/[^/]+|badges\/[^/]+(?:\/[^/]+)?)\/?$/i;
/** What pages call the place beside a name where that stands. */
const TITLE_OF_PERSON = /(?:user|member|author|poster|profile|role|rank|group|badge|flair)s?[-_]*title/i;
/** What some pages show where a name should be. */
const NO_NAME = /^(?:the )?(?:author|user|member|profile)s?$/i;
const PORTRAIT = 'img:is([src*="avatar" i], [class*="avatar" i], [alt*="avatar" i]), [class~="avatar" i]';
/** What stands before the name in "By Ada Quill" and "[Gates] Posted 12 hours ago by Ada Quill". */
const BYLINE = /^(?:\[[^\]]+\] )?(?:(?:written|posted|published|submitted|authored|words|story|text)(?: (?=.{0,30}\d).{1,40}?)? )?by:? /i;
const BOOKMARK = 'a[rel~="bookmark"]';
/** The names and signs of a link that leads to the place where it stands. */
const PERMALINK = /\bperma(?:nent )?link\b/i;
const SIGN = /^\s*[#¶§★∞]\s*$/;
/** When something was written; a permanent link stands for it. */
const MOMENT = `time, relative-time, abbr[class~="published"], [itemprop^="date"], [class~="date"], [class*="timestamp" i], [class*="relativetime" i], [class*="relative-date" i], ${BOOKMARK}`;
/** What else a permanent link shows: the number of a reply, or its age, with the date and the time in its label. */
const NUMBER = /^\s*#\d+\s*$/;
const FIRST = /^\s*#1\s*$/;
const FULL_DATE = /^(?=.*\b20\d\d\b)(?=.*\b\d{1,2}[:.]\d\d\b).{10,60}$/;
/** "Today 15:42:13" */
const DAY_AND_TIME = /^\W*\p{L}+,? (?:at )?\d{1,2}[:.]\d\d(?:[:.]\d\d)?(?: ?[ap]\.?m\.?)?\W*$/iu;
/** A date without a time. */
const DAY = /^(?=.*\b(?:19|20)\d\d\b)(?=.*\b\d{1,2}\b).{8,40}$/;
const AGE = /^\W*\d+ ?(?:s|m|h|d|w|y|min|mo|yr|(?:second|minute|hour|day|week|month|year)s? (?:ago|later))$/i;
/** The end of a line that says who posted something, where, and how long ago. */
const POSTED_AGO = /[·•|] ?\d+ ?(?:[smhdwy]|(?:second|minute|hour|day|week|month|year)s?)(?: ago)?\s*$/i;
/** What a post says it is about. */
const HASHTAG = /^\s*#\p{L}/u;
/** Where a page leads people who want to answer: "Log in or register to comment". */
const LOG_IN = /[/=](?:(?:log|sign)[-_]?(?:in|up)|register|registration)(?:\.\w+)?(?=$|[/?&;#])/i;
/** What stands between a name and a date. */
const SEPARATOR = /^[•·|–—]$/;

/** What stands around the posts of a page, and what sites call it. */
const LANDMARK = 'nav, aside:not(:has(h1)), dialog, [role="navigation"], [role="complementary"], [role="contentinfo"], [role="banner"], [role="search"], [role="dialog"], #secondary';
const SURROUNDING = nameTest('ads?|advert\\w*|billboard|sponsor\\w*|banner|newsletter\\w*|subscribe|cookies?|consent|(?<!(?:has|with|no)-)sidebar|breadcrumbs?|pagination|sharing|social-\\w+|infobox|menu|nav|navbar|navigation|toolbar|modal|tooltip|(?:log|sign)-?(?:in|up)|site-footer|related|recommend\\w*|most-(?:read|popular|viewed|watched)');
/** What a page calls a discussion for search engines, if not in a script. */
const DISCUSSION = '[itemtype$="/DiscussionForumPosting"], [itemtype$="/QAPage"]';
/** What a page calls the place where it shows a draft. */
const PREVIEW = /preview/i;
/** Parts of a post that say something about it or its author. */
const ABOUT = nameTest('byline|avatar|badges?|signature|poster|postleft|message-user|(?:author|user|post|member)[-_]?(?:bio|box|card|info|information|details|extras|pane|profile|stats)');
const COMMENT_BOX = nameTest('comments?|replies');
const CAPTION = nameTest('\\w*caption');
const ADVERTISEMENT = /^(?:ads?|advertisement|advertorial|(?:our )?sponsor(?:s|ed)?(?: (?:by|posts?|content)\b.*)?|promoted|paid (?:post|content|partnership)|partner content)$/i;
const IN_LINE = 'b, em, i, small, span, strong';
/** What often names a person, a date or another page only. */
const LABELS = `a[href], ${MOMENT}`;
/** A post never reaches beyond these. */
const LIST = 'html, body, main, ul, ol, dl, table, tbody, [role="main"], [role="feed"], [role="list"]';
/** Fields in which somebody can write, or say what they want. */
const ANY_FIELD = 'textarea, select, [contenteditable], [role="textbox"], input:not([type="hidden"], [type="checkbox"], [type="submit"], [type="button"], [type="image"])';
/** Pages of a site that are no story. */
const OTHER_PAGES = [
  /^\/?$/,
  PROFILE,
  // forms, and the results of a search
  /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:(?:log|sign)-?(?:in|up|out)|register|join|dashboard|subscribe|newsletters?|donate|search)(?:\/|$)/i,
  // lists: of a topic, of a board, of a day
  /^\/categor(?:y|ies)\//i,
  /\/(?:(?:hash)?tag(?:s|ged)?|categor(?:y|ies)|feeds?)\/[^/]+\/?$/i,
  /^\/c\/.+\/\d+\/?$|\/forums\/[^/]+\.\d+\/?$|\/(?:viewforum|forumdisplay)\.php$/i,
  /\/20\d\d(?:\/\w{1,3}){0,2}\/?$/
];
/** What asks the same page for other entries, or for another order of them. */
const PAGING = /[?&](?:page|paged|skip|start|offset|show|limit|per_page|sort|order)=/i;

/** Letters of running text that make an article: when something else says that it is one, and when nothing does. */
const SHORT_ARTICLE = 120;
const LONG_ARTICLE = 1500;
/** Shorter pieces of text are labels. */
const LABEL = 20;
/** Fewer words than these are no headline of their own, and no sentence. */
const HEADLINE = 4;
const SENTENCE = 6;
/** A character of these scripts says about as much as three letters. */
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** Korean writes small words together with the others, so a sentence there has fewer of them. */
const KOREAN_SENTENCE = /(?:\p{Script=Hangul}\P{L}*){10}/u;
/** Pieces of a line that are looked at, on each side of a link. */
const LONGEST_LINE = 20;
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** What was found on the page; rest: the text of the story before it. @type {WeakMap<Element, 'story'|'rest'|'reply'|'article'>} */
const kinds = new WeakMap();
/** Headlines and dates without another post beside them so far. The next one shows that they are several, and where each of them ends. */
const lonelyTitles = /** @type {Set<Element>} */ (new Set());
const lonelyDates = /** @type {Set<Element>} */ (new Set());
/** The article of the page at an address, or the first post of its discussion. Until there is one: how much text of no post was seen, and how much is worth a look. */
let page = pageAt('');
/** The address a page gives itself, and where it was seen first: sites that change pages in place leave an old one behind. */
let canonical = { address: '', seenAt: '' };
/** Answers about the page as it is now. Every look at it starts without them. */
let look = newLook();

/** @type {import('../site.js').PageSite} */
export const everywhere = {
  hosts: [],
  posts: '',

  find(part) {
    look = newLook();
    // Who asks for the whole page may have missed a part of it, or what was found there.
    if (part === document.documentElement || page.address !== location.href || page.article?.element.isConnected === false) page = pageAt(location.href);
    if (page.article?.isCertain) {
      // What others say about it is no part of its text.
      repliesIn(part);
      return [];
    }
    const posts = postsIn(part);
    if (page.article) {
      const { body, title } = page.article;
      const isAnswered = title !== null && posts.length > 0 && isDiscussion(title);
      if (!isAnswered && !posts.some((card) => card.contains(body))) return title ? [] : posts;
      // It is the first post of a discussion, or a note beside one.
      page.article = null;
      if (isAnswered) return postsIn(document.body);
    }
    // The words of a post, or beside the posts, are not those of an article.
    if (isOutside(part) && !postAround(part)) page.text += weigh(part, isNotOwn).get(part) ?? 0;
    if (page.text < page.enough) return posts;
    // The whole page is looked at, so a page that keeps adding text is asked less and less often.
    page.text = 0;
    page.enough *= 2;
    // An article is what belongs to no post of the page, so all of them have to be known.
    const all = part.contains(document.body) ? posts : postsIn(document.body);
    page.article = articleIn(document.body);
    if (!page.article) return all;
    // Its own date is among these.
    if (page.article.isCertain) lonelyDates.clear();
    const { element, title } = page.article;
    kinds.set(element, 'article');
    return title ? [element] : [element, ...all.filter((card) => kinds.get(card) === 'reply')];
  },

  read(post) {
    look = newLook();
    if (isPrivatePage() || isPrivateCard(post, (part) => belongsTo(part, post))) return null;
    const kind = kinds.get(post);
    if (kind === 'article') return post === page.article?.element ? readArticle(post) : null;
    if (!kind || (page.article && (page.article.title || kind === 'story'))) return null;
    const title = kind === 'story' ? titleOf(post) : null;
    if (title && isOnThisSite(title.address) && isPrivateAddress(title.address)) return null;
    return title ? readStory(post, title) : readReply(post);
  }
};

/** @param {string} address */
function pageAt(address) {
  return { address, article: /** @type {Article|null} */ (null), first: '', hasReplies: false, text: 0, enough: LABEL };
}

function newLook() {
  return {
    address: addressOfPage(),
    titles: /** @type {Map<Element, Title|null>} */ (new Map()),
    signed: /** @type {Map<Element, boolean>} */ (new Map()),
    outside: /** @type {Map<Element, boolean>} */ (new Map())
  };
}

/** @template Answer @param {Map<Element, Answer>} answers @param {Element} element @param {(element: Element) => Answer} find @returns {Answer} */
function remembered(answers, element, find) {
  const known = answers.get(element);
  if (known !== undefined) return known;
  const answer = find(element);
  answers.set(element, answer);
  return answer;
}

/** The stories and the replies of a part. Beside an article there are no stories. @param {Element} part @returns {Element[]} */
function postsIn(part) {
  const { stories, links } = page.article ? { stories: [], links: [] } : storiesIn(part);
  const replies = repliesIn(part);
  // Beside posts with an author and a date, a plain list of links leads elsewhere.
  page.hasReplies ||= replies.size > 0;
  if (page.hasReplies) return [...stories, ...replies];
  links.forEach(noteStory);
  return [...stories, ...links];
}

// ---------------------------------------------------------------- stories

/** @param {Element} part @returns {{ stories: Set<Element>, links: Element[] }} links: stories of a page that has nothing better */
function storiesIn(part) {
  const titles = titlesIn(part);
  if (titles.length > 0) titles.push(...lonelyTitlesBeside(part));
  const marked = titles.filter((title) => title.isMarked);
  /** @type {Set<Element>} */
  const found = new Set();
  /** @type {Element[]} */
  const links = [];
  for (const title of marked) {
    const { card, hasNeighbour } = cardAround(title.element, title);
    if (!hasNeighbour) lonelyTitles.add(title.element);
    // One headline alone is a link to something else, and the title of a discussion is not one of its posts.
    const isOne = (hasNeighbour || marked.length > 1) && !(title === marked[0] && isTitleOfPage(title.element));
    if (isOne || isSigned(card)) found.add(card);
  }
  found.forEach(noteStory);
  // What a page marks as titles says more about its cards than other links do.
  for (const title of titles.filter((title) => !title.isMarked)) {
    if (postAround(title.element)) continue;
    const { card, hasNeighbour } = cardAround(title.element, title);
    if (!hasNeighbour) lonelyTitles.add(title.element);
    if (isSigned(card)) {
      noteStory(card);
      found.add(card);
    } else if (hasNeighbour) links.push(card);
  }
  return { stories: found, links };
}

/** The lonely headlines outside of a part, to be looked at again. @param {Element} part @returns {Title[]} */
function lonelyTitlesBeside(part) {
  const lonely = [...lonelyTitles];
  lonelyTitles.clear();
  for (const title of lonely) {
    const known = postAround(title);
    if (known) kinds.delete(known);
  }
  return lonely.filter((title) => !part.contains(title)).flatMap(titlesIn);
}

/** @param {Element} card */
function noteStory(card) {
  kinds.set(card, 'story');
  for (const part of restOf(card, titleOf(card)?.address)) kinds.set(part, 'rest');
}

/**
 * What follows a headline up to the next one, on a page where nothing holds a story together.
 * @param {Element} card
 * @param {string} [address]   of the story
 */
function restOf(card, address) {
  /** @type {Element[]} */
  const rest = [];
  if (!card.matches(`${HEADING}, dt, a:has(${HEADING})`)) return rest;
  for (let part = card.nextElementSibling; part; part = part.nextElementSibling) {
    if (within(part, `${HEADING}, dt, hr`).some(isOutside) || isAround(part) || titlesIn(part).some((title) => title.address !== address)) break;
    if (!part.matches(NOT_TEXT)) rest.push(part);
  }
  return rest;
}

/** @param {Element} part @returns {Title[]} */
function titlesIn(part) {
  return within(part, `${HEADING}, ${ENTRY_TITLE}, a[href]`).map((element) => remembered(look.titles, element, titleAt)).filter((title) => title !== null);
}

/** @param {Element} element a heading, the title of an entry or a link @returns {Title|null} */
function titleAt(element) {
  if (!isOutside(element) || saysWhoSomebodyIs(element)) return null;
  const isHeading = element.matches(`${HEADING}, ${ENTRY_TITLE}`);
  // The name above a quoted post leads to that post.
  if (!isHeading && (element.closest(`${HEADING}, blockquote`) || element.querySelector(HEADING))) return null;
  const isMarked = isHeading || element.matches(MARKED_TITLE);
  if (!isMarked && !(saysWhatItIs(element) && standsAlone(element, 1))) return null;
  const link = isHeading ? linkOf(element) : /** @type {HTMLAnchorElement} */ (element);
  // Some forums show the date of a post where others have its headline.
  if (!link || (isHeading && isMoment(link.textContent))) return null;
  const address = cleanUrl(link.href);
  // The title of a draft shows where the story beside it ends.
  return isStoryAddress(address) || (isMarked && address && isPrivateAddress(address)) ? { element, address, isMarked } : null;
}

/** Whether an element shows the group, the rank or the badge of a person. @param {Element} element */
function saysWhoSomebodyIs(element) {
  return [element, element.parentElement].some((part) => TITLE_OF_PERSON.test(part?.getAttribute('class') ?? ''));
}

/** Whether the text of a link is more than a name, a date, an address or "Read the full article". @param {Element} link */
function saysWhatItIs(link) {
  const isSomethingElse = link.matches(MARKED_AUTHOR) || ADDRESS.test(link.textContent) || READ_MORE.test(link.textContent);
  return !isSomethingElse && hasWords(textOf(link, { without: MOMENT, evenTransparent: true }), HEADLINE);
}

/** The link of a heading: around it, in it, laid over its card, "Read more" below it, or in the line above an entry. @param {Element} heading @returns {HTMLAnchorElement|null} */
function linkOf(heading) {
  const title = foldText(plainTextOf(heading));
  const isMost = (/** @type {string} */ text) => foldText(text).length > title.length / 2;
  const own = /** @type {HTMLAnchorElement|null} */ (heading.closest('a[href]')) ?? linksOf(heading).find((link) => isMost(link.textContent));
  if (own) return own;
  const below = restOf(heading).flatMap((part) => linksOf(part)).find((link) => READ_MORE.test(link.textContent));
  if (below) return below;
  const labelOf = (/** @type {Element} */ link) => link.getAttribute('aria-label') ?? '';
  for (let card = heading.parentElement; card && !card.matches(LIST); card = card.parentElement) {
    const overlay = linksOf(card, '[aria-label]').find((link) => isMost(labelOf(link)) && title.includes(foldText(labelOf(link))));
    if (overlay) return overlay;
  }
  const term = heading.closest('dd')?.previousElementSibling;
  return (term?.matches('dt') && linksOf(term).find((link) => isStoryAddress(cleanUrl(link.href)))) || null;
}

/**
 * Whether a link has a line for itself. One in the middle of a sentence is no headline and no signature.
 * @param {Element} link
 * @param {number} tooMany   words before it; "posted by" may stand before a name
 */
function standsAlone(link, tooMany) {
  // Some sites put a link into several boxes of its own.
  let piece = link;
  for (let around = link.parentElement; around && plainTextOf(around) === link.textContent; around = around.parentElement) if (isInLine(around)) piece = around;
  // A bold one may be followed by a summary.
  return !hasWordsBeside(piece, 'previousSibling', tooMany) && (piece.closest('b, strong') !== null || !hasWordsBeside(piece, 'nextSibling', 8));
}

/** Whether that many words stand on one side of a piece in its line. Other links do not count. @param {Element} piece @param {'previousSibling'|'nextSibling'} side @param {number} count */
function hasWordsBeside(piece, side, count) {
  let text = '';
  let place = /** @type {Node} */ (piece);
  for (let steps = 0; steps < LONGEST_LINE; steps++) {
    while (!place[side]) {
      if (!place.parentElement || !isInLine(place.parentElement)) return false;
      place = place.parentElement;
    }
    place = /** @type {Node} */ (place[side]);
    if (place instanceof Element && (place.tagName === 'BR' || !isInLine(place))) return false;
    if (place instanceof Text) text += ` ${place.data}`;
    else if (place instanceof Element && place.tagName !== 'A') text += ` ${textOf(place, { evenTransparent: true })}`;
    // Some lists begin with the date.
    if (hasWords(text, count) && !isDay(text)) return true;
  }
  return false;
}

/** @param {string} address */
function isStoryAddress(address) {
  if (!address || isOfThisPage(address)) return false;
  if (PAGING.test(address) && new URL(address).pathname === location.pathname) return false;
  return !isOnThisSite(address) || !(isOtherPage(address) || isOfPeople(new URL(address)));
}

/** Whether the page shows what is at an address, or a part of it: later answers of a discussion, or one of them. @param {string} address */
function isOfThisPage(address) {
  const { pathname, searchParams } = new URL(address);
  const folder = pathname.replace(/\/(?:index\.\w+)?$/, '');
  return isOnThisSite(address) && [cleanUrl(location.href), look.address].some((own) => {
    const here = new URL(own);
    if (here.pathname === pathname) return Array.from(searchParams).every(([name, value]) => here.searchParams.get(name) === value);
    return searchParams.size === 0 && `${here.pathname}/`.startsWith(`${folder}/`);
  });
}

/** Whether an address is that of a person. @param {URL|HTMLAnchorElement} address */
function isOfPerson({ pathname, search }) {
  return PROFILE.test(pathname) || PROFILE_OF_PROGRAM.test(pathname + search);
}

/** Whether an address is that of a person, or of what people belong to. @param {URL|HTMLAnchorElement} address */
function isOfPeople(address) {
  return isOfPerson(address) || GROUP.test(address.pathname);
}

/** @param {string} address of this site */
function isOtherPage(address) {
  const { pathname } = new URL(address);
  return isPrivateAddress(address) || OTHER_PAGES.some((pattern) => pattern.test(pathname));
}

/** The headline of a card. A link that follows an author is what this person wrote. @param {Element} card */
function titleOf(card) {
  const all = titlesIn(card).filter(({ element }) => belongsTo(element, card));
  // Some pages have every card twice, for wide windows and for narrow ones.
  const visible = all.filter(({ element }) => textOf(element) !== '');
  const titles = visible.length > 0 ? visible : all;
  const author = card.querySelector(AUTHOR);
  return titles.find((title) => title.isMarked) ?? titles.find(({ element }) => !author || isBefore(element, author)) ?? null;
}

/** @param {Element} card @param {Title} title @returns {PostParts|null} */
function readStory(card, { element, address, isMarked }) {
  const names = textOf(element).split('\n').filter(Boolean);
  // A word above the headline says what it is about.
  const separator = hasWords(names[0] ?? '', HEADLINE) ? ' ' : ': ';
  const headline = isMarked ? names.join(separator).replace(TITLE_LABEL, '') : names.find((line) => hasWords(line, HEADLINE)) ?? '';
  // What stands above a headline is a label, or a note about the story.
  const parts = [card, ...restOf(card, address)];
  const author = authorOf(parts, address);
  const isAboveHeadline = (/** @type {Element} */ part) => part === element || (isBefore(part, element) && !part.contains(element));
  const isLeftOut = (/** @type {Element} */ part) => isNotOwn(part) || COMMENT_BOX(part) || (isMarked && isAboveHeadline(part)) || (!parts.includes(part) && !part.contains(element) && isOfSomebodyElse(part, author));
  const isOfPage = isTitleOfPage(element);
  // Where a page does not say what is a comment, no words are better than those of several people.
  const isMixed = isOfPage && isConversation(card, weigh(card, isLeftOut));
  const lines = isMixed ? [] : parts.flatMap((part) => (part === element ? [] : linesOf(part, address, isLeftOut)));
  const sentences = lines.filter(isSentence);
  // The headline of an answer leads to its place in the discussion, and the answer may be one word.
  const summary = sentences.length === 0 && linkOf(element)?.hash ? lines.filter((line) => line !== '' && !line.includes(headline)).slice(0, 1) : sentences;
  // Some summaries go on in the line of the headline.
  const all = summary.some((line) => line.includes(headline)) ? summary : [headline, ...summary];
  const isMore = hasWords(headline, HEADLINE) || summary.length > 0 || author.author !== '' || holds(card, MOMENT);
  // On the page of a post its title may lead to its picture, or to another site.
  const own = isOnThisSite(address) && !PICTURE.test(address) ? address : ownPageOf(card) ?? (isOfPage ? look.address : undefined);
  // A headline about a post on another site is not that post.
  const identity = own ? identityOfPage(own) : { key: `u:${address}`, url: address };
  return hasWords(headline, 1) && isMore && identity
    ? { ...identity, ...author, text: shorten(all.join('\n\n')), ad: textOf(card).split('\n').some((line) => ADVERTISEMENT.test(line)), image: parts.map(pictureOf).find(Boolean) ?? '' }
    : null;
}

/** Whether a part of a story is what another person has said about it, the last answer in a list of discussions for example. @param {Element} part @param {Author} author */
function isOfSomebodyElse(part, { author }) {
  if (!author || !isSigned(part) || !hasOwnWords(part)) return false;
  const signature = signatureOf(part, '') ?? portraitOf(part);
  return signature !== null && signature.author !== author;
}

/** The page a site has about a story that leads elsewhere. @param {Element} card */
function ownPageOf(card) {
  const links = linksOf(card).filter((link) => isOnThisSite(link.href) && !isOtherPage(link.href));
  const isPermalink = (/** @type {HTMLAnchorElement} */ link) => PERMALINK.test(`${link.className} ${link.title} ${link.textContent}`);
  return (links.find((link) => COMMENTS.test(link.textContent)) ?? links.find((link) => isPermanent(link) || isPermalink(link)))?.href;
}

// ---------------------------------------------------------------- replies

/** @param {Element} part @returns {Set<Element>} */
function repliesIn(part) {
  /** @type {Set<Element>} */
  const found = new Set();
  const lookAround = (/** @type {Element} */ date) => {
    const around = postAround(date);
    const { card, hasNeighbour } = cardAround(date, null);
    if (!isSigned(card)) return;
    if (around && kinds.get(around) !== 'reply' && (card === around || !around.contains(card) || !isOneOfAnswers(card, around))) return;
    if (hasNeighbour || (!holds(card, 'h1') && isOneOfSeveral(card))) {
      found.add(card);
      kinds.set(card, 'reply');
    } else lonelyDates.add(date);
  };
  datesIn(part).forEach(lookAround);
  if (found.size > 0) {
    // They may have a neighbour now.
    const others = [...lonelyDates].filter((date) => date.isConnected);
    lonelyDates.clear();
    others.forEach(lookAround);
  }
  return found;
}

/** Whether a part of a story is what somebody has said about it: one of several that are built alike, each with its author and its date. @param {Element} card @param {Element} story */
function isOneOfAnswers(card, story) {
  const answers = Array.from(card.parentElement?.children ?? []).filter((one) => isBuiltLike(one, card) && isSigned(one) && saysSomething(one));
  const headline = titleOf(story)?.element ?? story;
  return answers.length > 1 && answers.includes(card) && answers.some(holdsText) && !answers.some((one) => one.contains(headline));
}

/** What says when something was written. Some dates are buttons that tell more about it. @param {Element} part */
function datesIn(part) {
  return within(part, LABELS).filter((element) => (element.matches(MOMENT) || isPermanent(element)) && isOutside(element.closest('button')?.parentElement ?? element));
}

/** Whether there is another post further out. The comments below an article do not make it one of several. @param {Element} card */
function isOneOfSeveral(card) {
  const isCompany = (/** @type {Element} */ part) => isSigned(part) && (isBefore(part, card) || !COMMENT_BOX(part));
  for (let part = card; part.parentElement; part = part.parentElement) {
    if (Array.from(part.parentElement.children).some((other) => other !== part && isCompany(other))) return true;
  }
  return false;
}

/** Whether a part says who wrote it and when: only a post does. @param {Element} part */
function isSigned(part) {
  return remembered(look.signed, part, () => (holds(part, BOOKMARK) || holds(part, AUTHOR)) && (holds(part, MOMENT) || within(part, 'a[href]').some(isPermanent)));
}

/** @param {Element} card @returns {PostParts|null} */
function readReply(card) {
  // Some pages empty the cards that are out of sight. What they leave there names nobody and no date.
  if (!isSigned(card)) return null;
  // Its author is changing it, and the page may show the draft in its place.
  if (holds(card, '[aria-busy="true"]')) return null;
  const permanent = linksOf(card).find((link) => isPermanent(link) && isOnThisSite(link.href) && !isOfPeople(link))?.href ?? (card.id && `${cleanUrl(location.href)}#${card.id}`);
  // The part behind # is what leads to one reply of a page.
  const own = permanent && cleanUrl(permanent) + new URL(permanent).hash;
  // The first post of a discussion has its address, and its title.
  const heading = titleOfPage(document.body);
  const discussion = addressOfDiscussion(heading);
  const isFirst = own === discussion || own === `${discussion}/1` || linksOf(card).some((link) => link.href === permanent && FIRST.test(link.textContent)) || (own !== '' && own === page.first);
  const url = isFirst ? discussion : own;
  const title = isFirst ? heading : null;
  const by = authorOf([card], url);
  const text = wordsOfReply(card, by);
  if (!/\p{L}/u.test(text)) return null;
  // An answer may repeat it.
  if (isFirst) page.first = own;
  return {
    ...(url ? { key: `u:${url}`, url } : { ...identityOfText(text, by.author), url: cleanUrl(location.href) }),
    ...by,
    text: title ? shorten(`${textOf(title)}\n\n${text}`) : text,
    ad: false,
    image: pictureOf(card)
  };
}

/** What somebody has answered. It may be no more than a link, with the title of the page it leads to. @param {Element} card @param {Author} author */
function wordsOfReply(card, { author }) {
  const name = within(card, AUTHOR).find((marker) => nameIn(marker) === author);
  // Above the author stands who has passed the post on, and when.
  const isAboveAuthor = (/** @type {Element} */ part) => name !== undefined && isBefore(part, name) && !part.contains(name) && isSigned(part);
  // The author and the date stand in its header, and who liked it in its footer.
  const isLeftOut = (/** @type {Element} */ part) => isNotOwn(part) || part.matches('header, footer') || isAboveAuthor(part);
  const body = bodyOf(card, weigh(card, isLeftOut));
  const isInText = (/** @type {Element} */ link) => link.closest('header, footer') === card.closest('header, footer') && standsAlone(link, 1);
  return joined(linesOf(body, '', isLeftOut, !isSigned(body)))
    || joined(linesOf(body, '', isLeftOut, true))
    || joined(linksOf(card).filter((link) => isInText(link) && isOutside(link) && !isPermanent(link) && saysWhatItIs(link)).map((link) => textOf(link)));
}

/** The address of the discussion on the page. Where it was opened at a later answer, its title leads to all of it. @param {Element|null} title */
function addressOfDiscussion(title) {
  const link = title && linkAround(title);
  const address = link ? cleanUrl(link.href) : '';
  return address && new URL(address).pathname !== '/' && isOfThisPage(address) ? address : look.address;
}

/** Whether a link leads to one post alone, as dates and numbers do. @param {Element} link */
function isPermanent(link) {
  // "See #12" is a part of the text.
  if (NUMBER.test(link.textContent)) return !link.closest('p, blockquote');
  return holds(link, MOMENT) || isMoment(link.textContent) || FULL_DATE.test(link.getAttribute('aria-label') ?? link.getAttribute('title') ?? '');
}

/** Whether a text is only a date. @param {string} text */
function isDay(text) {
  return DAY.test(text.trim()) && !hasWords(text, HEADLINE);
}

/** Whether a text is only a date with a time. @param {string} text */
function isMoment(text) {
  return (FULL_DATE.test(text.trim()) || DAY_AND_TIME.test(text.trim())) && !hasWords(text, SENTENCE);
}

// ---------------------------------------------------------------- articles

/** @param {Element} root @returns {Article|null} */
function articleIn(root) {
  // Some sites say of their front page, too, that it is an article.
  const facts = factsOfPage();
  const isPublished = location.pathname !== '/' && (metaOf('og:type') === 'article' || facts.some(isArticle));
  const weights = weigh(root, (part) => isBesideArticle(part, isPublished));
  const weight = weights.get(root) ?? 0;
  const heading = titleOfPage(root);
  // Posts may have headings of their own.
  const title = heading && !postAround(heading) ? heading : null;
  if (weight < LABEL || !(title || isPublished) || isNoArticle()) return null;
  // Newspapers add the next article below the first one, and change the address of the page when a person gets there.
  const own = title?.closest('article');
  if (own && Array.from(root.querySelectorAll('article:has(h1)')).some((other) => !other.contains(own) && !own.contains(other))) return articleIn(own);
  const body = bodyOf(root, weights);
  if (root === document.body && (isConversation(body, weights) || isDiscussion(title))) return null;
  // The title stands above the text, or else the author does.
  let element = /** @type {Element|null} */ (body);
  while (element && !(title ? element.contains(title) : signatureOf(element, look.address))) element = element.parentElement;
  element ??= body;
  if (!title) return { element, title, body, isCertain: false };
  const article = { element, title, body, isCertain: isPublished && !saysItIsDiscussion(facts) };
  const isMarked = isPublished || body.closest('article') !== null;
  // However short a text is, somebody wrote it if it is dated with a link to itself.
  if (weight < SHORT_ARTICLE) return linksOf(element).some(isPermanent) ? article : null;
  // Headlines with a few lines below each of them are a list, whatever the page says. So is the first entry of many.
  const headlines = Array.from((isMarked ? body : root).querySelectorAll('*')).filter((part) => kinds.get(part) === 'story').length;
  const isList = (headlines > 2 && weight / headlines < 100) || (!isMarked && titlesIn(body).some((one) => one.element.matches(ENTRY_TITLE)));
  return !isList && (isMarked || hasByline(element) || paragraphsOf(body, weights) >= LONG_ARTICLE) ? article : null;
}

/**
 * Whether a part of the page is not of its article. In a feed there may be posts that nobody can see or read yet. When
 * the page says that it is an article, headlines between its paragraphs are its own, wherever they lead.
 * @param {Element} part
 * @param {boolean} isPublished
 */
function isBesideArticle(part, isPublished) {
  const isBetween = isPublished && [part, part.nextElementSibling].some((one) => one && kinds.get(one) === 'rest');
  return isAround(part) || COMMENT_BOX(part) || part.matches('[role="feed"]') || (isPost(part) && !isBetween);
}

/**
 * Whether the page shows a discussion, although it may call itself an article: its answers say more than what stands
 * between its title and the first of them. An article is signed there, or long. Nothing in a box for comments counts.
 * @param {Element|null} title
 */
function isDiscussion(title) {
  const replies = Array.from(document.body.querySelectorAll('*')).filter((part) => kinds.get(part) === 'reply' && !isInCommentBox(part));
  if (replies.length < 2) return false;
  if (saysItIsDiscussion(factsOfPage())) return true;
  const isAbove = (/** @type {Node} */ node) => (!title || isBefore(title, node)) && isBefore(node, replies[0]);
  const above = lengthOfAll(Array.from(textsIn(document.body, LABEL, isNotOwn)).filter(isAbove));
  const isSignedAbove = above > 0 && within(document.body, AUTHOR).some((author) => isAbove(author) && !postAround(author));
  return !isSignedAbove && above < LONG_ARTICLE && above < lengthOfAll(replies.flatMap((reply) => Array.from(textsIn(reply, 1, isNotOwn))));
}

/** @param {Element} part */
function isInCommentBox(part) {
  for (let around = /** @type {Element|null} */ (part); around; around = around.parentElement) if (COMMENT_BOX(around)) return true;
  return false;
}

/** Whether several people have written most of a text, one below the other. Not every discussion marks the dates of its posts. @param {Element} body @param {Map<Element, number>} weights */
function isConversation(body, weights) {
  const most = (weights.get(body) ?? 0) / 2;
  return [body, ...body.querySelectorAll('*')].filter((part) => (weights.get(part) ?? 0) > most).some((part) => {
    const boxes = Array.from(part.children).filter((box) => weights.has(box) && !box.matches(`p, ${IN_LINE}`) && holds(box, AUTHOR));
    const cards = boxes.filter((box) => boxes.some((other) => other !== box && isBuiltLike(other, box)));
    const authors = new Set(cards.map((card) => signatureOf(card, '')?.author).filter(Boolean));
    return authors.size > 1 && cards.reduce((sum, card) => sum + (weights.get(card) ?? 0), 0) > most;
  });
}

/** Whether a text names its author. A list of texts does so again and again. @param {Element} element */
function hasByline(element) {
  const bylines = within(element, ARTICLE_AUTHOR).filter((part) => !part.parentElement?.closest(ARTICLE_AUTHOR));
  return bylines.length > 0 && bylines.length < 3;
}

/** The text that stands in paragraphs, one below the other: rows of payments or of letters do not. @param {Element} body @param {Map<Element, number>} weights */
function paragraphsOf(body, weights) {
  return Array.from(body.children).reduce((sum, part) => sum + (part.matches('p') ? weights.get(part) ?? 0 : 0), 0);
}

/** Whether a page is something else than an article, whatever it holds: a list, a search, or one that asks for a password. */
function isNoArticle() {
  const isOther = location.pathname !== '/' && isOtherPage(location.href);
  return isOther || Array.from(document.querySelectorAll('input[type="password"]')).some((field) => field.checkVisibility());
}

/** @param {Element} root */
function titleOfPage(root) {
  const wordsOf = (/** @type {Element} */ heading) => textOf(heading, { evenTransparent: true });
  const titles = Array.from(root.querySelectorAll('h1')).filter((heading) => {
    const isLogo = linkAround(heading)?.pathname === '/' && location.pathname !== '/';
    return !isLogo && wordsOf(heading) !== '';
  });
  const namedIn = (/** @type {string} */ name) => titles.find((heading) => foldText(name).includes(foldText(wordsOf(heading))));
  // What a page tells other sites may still be the title of the article before.
  return namedIn(document.title) ?? namedIn(metaOf('og:title')) ?? titles[0] ?? null;
}

/** The link of the title of a page. @param {Element} heading @returns {HTMLAnchorElement|null} */
function linkAround(heading) {
  return heading.closest('a[href]') ?? heading.querySelector('a[href]');
}

/** Whether a headline is the name of the page itself, wherever it leads. @param {Element} headline */
function isTitleOfPage(headline) {
  return location.pathname !== '/' && foldText(`${document.title} ${metaOf('og:title')}`).includes(foldText(textOf(headline, { evenTransparent: true })));
}

/** @param {Element} element @returns {PostParts|null} */
function readArticle(element) {
  const article = articleIn(element);
  const identity = identityOfPage(look.address);
  if (!article || !identity) return null;
  const { title, body, isCertain } = article;
  const address = cleanUrl(location.href);
  const isLeftOut = (/** @type {Element} */ part) => part === title || isBesideArticle(part, isCertain);
  const first = firstSentenceOf(body, isLeftOut);
  const lines = linesOf(body, address, (part) => isLeftOut(part) || (first !== null && isBesideText(part) && isBefore(part, first)));
  if (!lines.some(Boolean)) return null;
  // Above its first sentence stand the author, the date and buttons.
  const start = Math.max(0, lines.findIndex(isSentence));
  const above = linesOf(element, address, (part) => part === title || !isBefore(part, body) || isNotOwn(part));
  const guess = signatureOf(element, look.address) ?? bylineIn([...above, ...lines.slice(0, start)]);
  const isOldHead = isHeadLeftBehind();
  const author = isOldHead ? guess ?? { author: '', authorUrl: '' } : authorOfArticle(element, guess);
  const nameOfPage = metaOf('og:title');
  // A page that shows no title may be called "Ada on Mastodon".
  const isNamedAfterAuthor = author.author !== '' && nameOfPage.includes(author.author);
  const headline = title ? textOf(title).replace(/\s+/g, ' ') : isNamedAfterAuthor ? '' : nameOfPage;
  return {
    ...identity,
    ...author,
    text: shorten([headline, joined(lines.slice(start))].filter(Boolean).join('\n\n')),
    ad: false,
    image: isOldHead ? pictureOf(element) : metaOf('og:image')
  };
}

/** Whether a part only has facts in rows, or says what a picture shows. @param {Element} part */
function isBesideText(part) {
  return part.matches('table, figcaption') || CAPTION(part);
}

/**
 * Where the paragraphs of an article begin, or null if it has little else than rows and pictures.
 * @param {Element} body
 * @param {(part: Element) => boolean} isLeftOut
 */
function firstSentenceOf(body, isLeftOut) {
  /** @type {Text[]} */
  const texts = [];
  for (const text of textsIn(body, LABEL, (part) => isLeftOut(part) || isBesideText(part))) {
    texts.push(text);
    const first = texts.find(({ data }) => isSentence(data));
    if (first && lengthOfAll(texts) >= SHORT_ARTICLE) return first;
  }
  return null;
}

// ---------------------------------------------------------------- what a page says about itself

/** @param {string} name */
function metaOf(name) {
  return document.head.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content')?.trim() ?? '';
}

/** What a page tells search engines, one object for each thing it is about. @returns {any[]} */
function factsOfPage() {
  return Array.from(document.querySelectorAll('script[type="application/ld+json"]')).flatMap((script) => {
    try {
      return thingsIn(JSON.parse(script.textContent));
    } catch {
      return []; // many of them are broken, and no other reader minds
    }
  });
}

/** The things in a piece of structured data. Between them stand nulls, words and lists of lists. @param {any} data @returns {any[]} */
function thingsIn(data) {
  const things = [data].flat(Infinity).filter((thing) => typeof thing === 'object' && thing !== null);
  return things.flatMap((thing) => [thing, ...thingsIn([thing['@graph'], thing.mainEntity])]);
}

/** @param {any} fact @param {RegExp} name */
const isOfType = (fact, name) => [fact['@type']].flat(Infinity).some((type) => typeof type === 'string' && name.test(type));

/** @param {any} fact */
const isArticle = (fact) => isOfType(fact, /(?:Article|Posting|Report)$/);

/** Whether a page calls itself a discussion. @param {any[]} facts */
const saysItIsDiscussion = (facts) => facts.some((fact) => isOfType(fact, /(?:^|\/)(?:DiscussionForumPosting|QAPage)$/)) || document.querySelector(DISCUSSION) !== null;

/** The first words of a value that may be words, a list of them, or something else. @param {any} value @returns {string} */
const wordsIn = (value) => [value].flat(Infinity).find((one) => typeof one === 'string' && one.trim() !== '')?.trim() ?? '';

/** Who writes everything on a page that names one author, a blog for example. @returns {Author} */
function authorOfSite() {
  return { author: metaOf('author'), authorUrl: '' };
}

/**
 * What a page tells search engines about the author of its article is better than a guess, if a person can read this name on it.
 * @param {Element} element
 * @param {Author|null} guess
 * @returns {Author}
 */
function authorOfArticle(element, guess) {
  const isShown = (/** @type {string} */ name) => name !== '' && plainTextOf(element).includes(name);
  // An author may be no more than a name.
  const authors = factsOfPage().filter(isArticle).flatMap(({ author }) => [author].flat(Infinity)).map((author) => (typeof author === 'string' ? { name: author } : author ?? {}));
  const fact = authors.find(({ name }) => wordsIn(name) !== '' && !ADDRESS.test(wordsIn(name)));
  const told = wordsIn(fact?.name);
  if (guess && !(fact && isOfType(fact, /^Person$/) && told !== guess.author && isShown(told))) return guess;
  const site = authorOfSite();
  // Some tell them "Staff reporter", and everybody else who it was.
  return told && (isShown(told) || !isShown(site.author)) ? { author: told, authorUrl: cleanUrl(wordsIn(fact.url)) } : site;
}

/** The address of the page as it wants to be known. */
function addressOfPage() {
  const here = cleanUrl(location.href);
  const given = cleanUrl(/** @type {HTMLLinkElement|null} */ (document.head.querySelector('link[rel="canonical"]'))?.href ?? '');
  if (given !== canonical.address) canonical = { address: given, seenAt: here };
  const isOwn = given && canonical.seenAt === here && isOnThisSite(given);
  // Some sites give the address of their front page on every page.
  return isOwn && (new URL(given).pathname !== '/' || location.pathname === '/') ? given : here;
}

/** Whether the head of the page still speaks of the article that was here before. */
function isHeadLeftBehind() {
  return canonical.address !== '' && canonical.seenAt !== cleanUrl(location.href);
}

/** @param {string} address */
function isOnThisSite(address) {
  const there = normalizeHost(new URL(address).hostname);
  const here = normalizeHost(location.hostname);
  return isWithin(there, here) || isWithin(here, there);
}

// ---------------------------------------------------------------- finding the way around a page

/** The part itself, if it matches, and what is in it, but nothing that somebody is typing. @param {Element} part @param {string} selector */
function within(part, selector) {
  const inside = Array.from(part.querySelectorAll(selector));
  return (part.matches(selector) ? [part, ...inside] : inside).filter((element) => !isTyped(element));
}

/** The links of a part that lead somewhere. @param {Element} part @param {string} [condition] */
function linksOf(part, condition = '') {
  const links = /** @type {HTMLAnchorElement[]} */ (within(part, `a[href]${condition}`));
  return links.filter((link) => URL.canParse(link.href) && belongsTo(link, part));
}

/** The story or reply an element is in. @param {Element} element */
function postAround(element) {
  let around = /** @type {Element|null} */ (element);
  while (around && !isPost(around)) around = around.parentElement;
  return around;
}

/** @param {Element} part */
function isPost(part) {
  const kind = kinds.get(part);
  return kind !== undefined && kind !== 'article';
}

/** Whether something in a card is its own and not that of a reply or story within it. @param {Element} part @param {Element} card */
function belongsTo(part, card) {
  for (let around = part; around !== card && around.parentElement; around = around.parentElement) if (isPost(around)) return false;
  return true;
}

/**
 * The post around a headline or a date: the largest part of the page that holds nothing of another one.
 * @param {Element} anchor
 * @param {Title|null} title   null for a reply
 * @returns {{ card: Element, hasNeighbour: boolean }}
 */
function cardAround(anchor, title) {
  let card = anchor;
  let hasText = false;
  /** The card of a headline before it would have held several posts. */
  let whole = /** @type {Element|null} */ (null);
  for (let around = card.parentElement; around; around = card.parentElement) {
    const others = Array.from(around.children).filter((part) => part !== card);
    const isOther = (/** @type {Element} */ part) => (title !== null && holdsStory(part, title)) || (isSigned(part) && isSigned(card) && (isBuiltLike(part, card) || holdsText(card) || (hasOwnWords(card) && hasOwnWords(part))) && !leadToSamePost(part, card));
    // A date, or a link that nothing marks as a title, needs one that is built alike.
    if (others.some((part) => (title?.isMarked || isBuiltLike(part, card)) && isOther(part))) {
      // Beside a card of its kind it may hold what others say about its story.
      const isCard = !whole || others.some((part) => isBuiltLike(part, card) && isOther(part));
      return { card: whole && !isCard ? whole : card, hasNeighbour: true };
    }
    if ((around.matches(LIST) && (title || !isHeadOfPost(around, card))) || others.some(isOther)) break;
    const above = others.filter((part) => isBefore(part, card));
    // Some forums show the author and a few words about them above the headline of a post.
    const isAuthorOf = (/** @type {Element} */ part) => holds(part, AUTHOR) && !holds(card, AUTHOR);
    // The title of the page and the text above a headline are not part of its story. What stands above a quoted post belongs to the one who quotes it.
    const isWhole = title ? hasTitleOfPage(others, title) || above.some((part) => holdsText(part) && !isAuthorOf(part)) : isSigned(card) && hasText && above.some(saysSomething);
    if (isWhole) break;
    if (!whole && others.some(isSigned) && holdsPosts(around)) {
      if (!title) break;
      whole = card;
    }
    hasText ||= others.some(holdsText);
    card = around;
  }
  return { card: whole ?? card, hasNeighbour: false };
}

/** Whether two parts are of the same post, because both show a link to it. @param {Element} one @param {Element} other */
function leadToSamePost(one, other) {
  const placesIn = (/** @type {Element} */ part) => linksOf(part).filter((link) => isPermanent(link) && (link.hash.length > 1 || cleanUrl(link.href) !== cleanUrl(location.href))).map((link) => link.href);
  const places = placesIn(one);
  return places.length > 0 && placesIn(other).some((place) => places.includes(place));
}

/** Whether a list is only the line above a post: one entry names its author, another one its date, and no other says more. @param {Element} list @param {Element} date */
function isHeadOfPost(list, date) {
  return list.matches('ul, ol, dl') && !isSigned(date) && !holdsText(list) && !Array.from(list.children).some((entry) => entry !== date && holds(entry, MOMENT));
}

/** Whether a part holds several posts, each with its author and its date. Whatever is around them, they have not been written by one person. @param {Element} part @returns {boolean} */
function holdsPosts(part) {
  const signed = Array.from(part.children).filter(isSigned);
  const speaking = signed.filter((one) => hasOwnWords(one) || holdsText(one));
  return speaking.some((one) => speaking.some((other) => one !== other && !leadToSamePost(one, other))) || signed.some(holdsPosts);
}

/** Whether a part holds the headline of another story; a card with a marked title may hold one link that looks like one. @param {Element} part @param {Title} title */
function holdsStory(part, title) {
  const others = titlesIn(part).filter((other) => other.address !== title.address);
  return others.some((other) => other.isMarked) || new Set(others.map((other) => other.address)).size > (title.isMarked ? 1 : 0);
}

/** Whether the title of the page is in one of these parts. Where stories have an h1 each, it is none. @param {Element[]} parts @param {Title} title */
function hasTitleOfPage(parts, title) {
  return !title.element.matches('h1') && parts.some((part) => holds(part, 'h1'));
}

/** @param {Element} one @param {Element} other */
function isBuiltLike(one, other) {
  return one.tagName === other.tagName && one.classList[0] === other.classList[0];
}

/** @param {Node} one @param {Node} other */
function isBefore(one, other) {
  return Boolean(other.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_PRECEDING);
}

/** @param {string} names @returns {(part: Element) => boolean} whether one of these words is in the class or the id of a part */
function nameTest(names) {
  const test = new RegExp(`(?:^|[-_ ])(?:${names})(?=$|[-_ ])`, 'i');
  return (part) => test.test(`${part.getAttribute('class') ?? ''} ${part.id}`) && !part.matches('html, body') && !part.querySelector('main, [role="main"], h1');
}

/** Whether a part stands around the posts. The header and the footer of a post are its own. @param {Element} part */
function isSurrounding(part) {
  const heading = part.firstElementChild;
  const isPaidFor = heading !== null && heading.matches(HEADING) && ADVERTISEMENT.test(heading.textContent.trim());
  return isPaidFor || part.matches(LANDMARK) || SURROUNDING(part) || isPreview(part) || (part.matches('header, footer') && !part.closest('article, main, [role="main"], li'));
}

/** Whether a part shows a draft. Lists of stories may be full of "previews", but nobody writes there, or there is one of its kind only. @param {Element} part */
function isPreview(part) {
  if (!PREVIEW.test(`${part.getAttribute('class') ?? ''} ${part.id}`) || part.matches('html, body')) return false;
  const fields = fieldsInSight();
  if (fields.length > 0) return !fields.some((field) => part.contains(field));
  const name = Array.from(part.classList).find((one) => PREVIEW.test(one));
  const isOneOfMany = name !== undefined && document.querySelectorAll(`${part.localName}.${CSS.escape(name)}`).length > 2;
  return !isOneOfMany && hasEditor();
}

/** @param {Element} part */
function isAround(part) {
  return isSurrounding(part) || ABOUT(part);
}

/** @param {Element} part */
function isNotOwn(part) {
  return isPost(part) || isAround(part);
}

/** Whether an element is in none of the boxes around the posts, and in no form. @param {Element} element @returns {boolean} */
function isOutside(element) {
  return remembered(look.outside, element, () => (!element.parentElement || isOutside(element.parentElement)) && (!element.matches(NOT_TEXT) || isListOfPosts(element)) && !isClosed(element) && !isSurrounding(element));
}

/** Whether a form only holds posts, so that somebody can tick them. Nobody can write in it. @param {Element} element */
function isListOfPosts(element) {
  return element.matches('form') && !element.querySelector(ANY_FIELD) && element.querySelectorAll(`${HEADING} a[href]`).length > 1;
}

// ---------------------------------------------------------------- words

/** @param {string} text @param {number} count   words with at least one letter */
function hasWords(text, count) {
  let found = 0;
  for (const { segment, isWordLike } of words.segment(text)) if (isWordLike && /\p{L}/u.test(segment) && ++found >= count) return true;
  return false;
}

/** @param {string} line */
function isSentence(line) {
  const isLong = hasWords(line, KOREAN_SENTENCE.test(line) ? HEADLINE : SENTENCE);
  return isLong && !isByline(line) && !(POSTED_AGO.test(line) && line.length < 100);
}

/** Whether a line names an author. "By the end of the year" does not. @param {string} line */
function isByline(line) {
  const name = line.replace(BYLINE, '');
  return name !== line && line.length <= 120 && !(/^by/i.test(line) && /^\p{Ll}/u.test(name));
}

/** @param {string[]} lines */
function joined(lines) {
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * The pieces of text a person sees in a part, without links, dates and buttons.
 * @param {Element} root
 * @param {number} shortest
 * @param {(part: Element) => boolean} isLeftOut
 * @returns {Generator<Text>}
 */
function* textsIn(root, shortest, isLeftOut) {
  const isNoText = (/** @type {Element} */ part) => part.matches(`a, ${MOMENT}, ${NOT_TEXT}`) || isClosed(part);
  if (isNoText(root)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element && (isNoText(node) || isLeftOut(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Text && !isClosed(node) && lengthOf(node.data) >= shortest && /\p{L}/u.test(node.data) && isShown(/** @type {Element} */ (node.parentElement))) yield node;
  }
}

/** How much a text says, in letters. @param {string} text */
function lengthOf(text) {
  return text.trim().length + 2 * (text.match(DENSE)?.length ?? 0);
}

/** @param {Text[]} texts */
function lengthOfAll(texts) {
  return texts.reduce((sum, { data }) => sum + lengthOf(data), 0);
}

/** Whether a part has text that is no label. @param {Element} part */
function holdsText(part) {
  return !textsIn(part, LABEL, isAround).next().done;
}

/** Whether a part has any words of its own, however few. @param {Element} part */
function saysSomething(part) {
  return !textsIn(part, 1, isAround).next().done;
}

/** Whether a part says more than who wrote it and when: it has a word in another line. @param {Element} part */
function hasOwnWords(part) {
  for (const { parentElement } of textsIn(part, 1, isAround)) if (parentElement && !holds(parentElement, `${AUTHOR}, ${MOMENT}`)) return true;
  return false;
}

/** How much running text the parts of a page hold, in letters. @param {Element} root @param {(part: Element) => boolean} isLeftOut @returns {Map<Element, number>} */
function weigh(root, isLeftOut) {
  /** @type {Map<Element, number>} */
  const weights = new Map();
  for (const { data, parentElement } of textsIn(root, LABEL, isLeftOut)) {
    for (let around = parentElement; around; around = around === root ? null : around.parentElement) weights.set(around, (weights.get(around) ?? 0) + lengthOf(data));
  }
  return weights;
}

/** The part that holds nearly all of the text. @param {Element} root @param {Map<Element, number>} weights */
function bodyOf(root, weights) {
  const enough = (weights.get(root) ?? 0) * 0.85;
  let body = root;
  for (;;) {
    const next = Array.from(body.children).find((part) => (weights.get(part) ?? 0) >= enough && enough > 0);
    if (!next || next.matches(`p, li, blockquote, pre, ${IN_LINE}`)) return body;
    body = next;
  }
}

/**
 * What a part says, line by line, without the lines that only name people, dates and other pages.
 * @param {Element} part
 * @param {string} ownAddress   links to it are words of the post
 * @param {(part: Element) => boolean} isLeftOut
 * @param {boolean} [isShort]   there are no such lines, or nothing else was found: a word or two beside a link are text, too
 */
function linesOf(part, ownAddress, isLeftOut, isShort = false) {
  // Of a long page only the beginning is read, so nothing is asked about the links in the rest of it.
  const links = part.matches(LABELS) ? [part] : [];
  const text = textOf(part, {
    without: (inside) => {
      if (isLeftOut(inside) || (inside.matches('a') && SIGN.test(inside.textContent))) return true;
      if (inside.matches(LABELS)) links.push(inside);
      return false;
    }
  });
  const labels = links.filter((link) => isLabel(link, ownAddress)).map((label) => ({ label, text: textOf(label) }))
    .filter((label) => label.text).sort((one, other) => other.text.length - one.text.length);
  const isAbout = (/** @type {typeof labels[0]} */ { label, text }) => label.matches(`${MOMENT}, ${AUTHOR}`) && !text.startsWith('@');
  const isInvitation = (/** @type {typeof labels[0]} */ { label }) => label instanceof HTMLAnchorElement && LOG_IN.test(label.pathname + label.search);
  return text.split('\n').filter((line) => {
    const named = labels.filter(({ text }) => line.includes(text));
    if (line.length < 100 && named.some(isInvitation)) return false;
    const rest = named.reduce((left, { text }) => left.replace(text, ' '), line);
    return !AGE.test(line) && !isMoment(line) && !SEPARATOR.test(line) && (rest === line || hasWords(rest, isShort && !named.some(isAbout) ? 1 : 3));
  });
}

/** Whether a link or a date may be no words of a post. A heading is, unless it only names somebody, and so is all of a quotation. @param {Element} link @param {string} ownAddress */
function isLabel(link, ownAddress) {
  if (link.closest('blockquote') || (ownAddress === '' && HASHTAG.test(link.textContent))) return false;
  const heading = link.closest(HEADING);
  if (!(link instanceof HTMLAnchorElement)) return !heading;
  if (cleanUrl(link.href) === ownAddress) return false;
  return !heading || (isOfPeople(link) && plainTextOf(heading).trim() === plainTextOf(link).trim());
}

/** Who wrote a post, as its parts say in one way or another. @param {Element[]} parts @param {string} address   of the post @returns {Author} */
function authorOf(parts, address) {
  const found = (/** @type {(part: Element, address: string) => Author|null} */ find) => parts.map((part) => find(part, address)).find(Boolean);
  return found(signatureOf) ?? found(portraitOf) ?? found((part) => bylineIn(textOf(part).split('\n'))) ?? authorOfSite();
}

/** @param {string[]} lines @returns {Author|null} */
function bylineIn(lines) {
  const author = nameOf(lines.find(isByline) ?? '');
  return author ? { author, authorUrl: '' } : null;
}

/** The author a page marks as such, or with a link to their page. @param {Element} card @param {string} address   of the post @returns {Author|null} */
function signatureOf(card, address) {
  const links = linksOf(card);
  const people = within(card, AUTHOR).flatMap((marker) => {
    const name = nameIn(marker);
    const around = /** @type {(HTMLAnchorElement|null)[]} */ ([marker.closest('a[href]'), ...marker.querySelectorAll('a[href]')]).filter((one) => one !== null);
    // A name within the link of the post does not lead to its author.
    const candidates = around.filter((one) => cleanUrl(one.href) !== address);
    const link = candidates.find((one) => nameIn(one) === name) ?? candidates[0];
    const isPerson = marker.matches(MARKED_AUTHOR) || (link && isOfPerson(link) && isOnThisSite(link.href) && standsAlone(link, 3));
    if (!isPerson || !belongsTo(marker, card) || marker.querySelector(AUTHOR)) return [];
    // The first link to a person often holds only a picture, or one letter in its place. Another one says the name, if only in a narrow window.
    const others = links.filter((other) => other.href === link?.href);
    const author = [name, ...others.map(nameIn), ...others.map((other) => other.textContent.trim())].find((text) => text.length > 1);
    return author && !author.startsWith('~') ? [{ author, authorUrl: link?.href ?? '' }] : []; // ~music is a group on some sites
  });
  // Who passes a post on is named first. The address of a post often begins with that of its author.
  return people.find(({ authorUrl }) => authorUrl && address.startsWith(`${authorUrl}/`)) ?? people[0] ?? null;
}

/** The name that belongs to the small picture of an author. @param {Element} card @returns {Author|null} */
function portraitOf(card) {
  const portrait = within(card, PORTRAIT).find((picture) => belongsTo(picture, card));
  const author = nameOf(portrait?.closest('[title]')?.getAttribute('title') ?? /^(.{2,60}?)(?:['’]s)?\s+(?:avatar|profile)/i.exec(portrait?.getAttribute('alt') ?? '')?.[1] ?? '');
  const link = /** @type {HTMLAnchorElement|null|undefined} */ (portrait?.closest('a[href]'));
  return author ? { author, authorUrl: link && isOfPerson(link) ? link.href : '' } : null;
}

/** The name an element shows, '' when there is none. @param {Element} element */
function nameIn(element) {
  const name = `${textOf(element, { without: MOMENT }).split('\n')[0]} `.replace(BYLINE, '').trim();
  return element.matches('a') ? name : nameOf(name);
}

/** The first name in a byline. @param {string} line */
function nameOf(line) {
  const name = line.replace(BYLINE, '').replace(/\s*[,|•·].*$|\s+[-–—]\s.*$|\s+(?:and|says|said|wrote|on|in|at|for|from)\b.*$|\s+\d.*$/i, '').replace(/:$/, '').trim();
  return NO_NAME.test(name) || isDay(name) ? '' : name;
}

/** A picture that is large enough to belong to the text. @param {Element} card */
function pictureOf(card) {
  const pictures = /** @type {HTMLImageElement[]} */ (within(card, 'img'));
  return pictures.find((picture) => picture.clientWidth >= 120 && picture.clientHeight >= 60 && !picture.matches(PORTRAIT) && belongsTo(picture, card))?.currentSrc ?? '';
}
