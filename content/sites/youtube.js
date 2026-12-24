/**
 * YouTube. A post is a video: its title, and on its own page the description, too. Its author is the channel.
 * A comment and a written post of a channel are posts of their own.
 */
import { identityOfPage, identityOfUrl } from '../../lib/identity.js';
import { textOf } from '../text.js';
import { partsOf } from './parts.js';

/** @typedef {import('../site.js').PostParts} PostParts */

const WRITTEN = 'ytd-comment-view-model, ytd-backstage-post-renderer, ytd-post-renderer';
const WATCH_PAGE = 'ytd-watch-metadata';
const SHORTS_PAGE = 'yt-reel-metapanel-view-model';
/** A card with a stack of pictures is a playlist: it only borrows the address of its first video. */
const CARD = 'yt-lockup-view-model:not(:has(yt-collection-thumbnail-view-model)), ytm-shorts-lockup-view-model, ytd-video-renderer, '
  + 'ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, ytd-rich-grid-media';
const CHANNEL = 'a:is([href*="/@"], [href*="/channel/"])';

/** @type {import('../site.js').PageSite} */
export const youtube = {
  hosts: ['youtube.com'],
  posts: `${WRITTEN}, ${WATCH_PAGE}, ${SHORTS_PAGE}, ${CARD}`,

  read(post, page) {
    if (post.matches(WRITTEN)) return readWritten(post);
    // A video that is attached to a written post belongs to it.
    if (post.closest(WRITTEN)) return null;
    if (post.matches(WATCH_PAGE)) return readWatchPage(post);
    if (post.matches(SHORTS_PAGE)) return readShortsPage(post, page);
    const link = /** @type {HTMLAnchorElement|null} */ (post.querySelector('a[href*="/watch?"], a[href*="/shorts/"]'));
    return link && videoOf(link.href, textOf(shownIn(post, '#video-title, h3 a')), post);
  },

  looksFull: (root) => !/^\/(?:@|channel\/|c\/|user\/)/.test(root.location.pathname)
    && root.querySelectorAll('a[href*="/watch?v="]:not([href*="list="])').length >= 5
};

/**
 * YouTube builds one card for every place where it can stand, and hides what is not for this one: a search result
 * holds the name of its channel twice.
 * @param {Element} post
 * @param {string} parts
 */
function shownIn(post, parts) {
  return Array.from(post.querySelectorAll(parts)).find((part) => textOf(part));
}

/** @param {string} address @param {string} text @param {Element} post @returns {PostParts|null} */
function videoOf(address, text, post) {
  const identity = identityOfUrl(address);
  if (!identity || !text) return null;
  const image = `https://i.ytimg.com/vi/${identity.key.slice('yt:'.length)}/mqdefault.jpg`;
  return { ...identity, ...channelOf(post), text, ad: Boolean(post.closest('ytd-ad-slot-renderer')), image };
}

/** When one goes to the next video the address changes seconds before the title: the page's own number belongs to the title. @param {Element} post */
function readWatchPage(post) {
  const title = textOf(post.querySelector('h1'));
  const description = textOf(shownIn(post, '#description-inline-expander :is(#snippet-text, #expanded)'));
  const number = post.closest('[video-id]')?.getAttribute('video-id');
  return videoOf(`https://www.youtube.com/watch?v=${number}`, title && [title, description].filter(Boolean).join('\n\n'), post);
}

/** @type {WeakMap<Element, PostParts>} */
const lastShort = new WeakMap();

/** One panel shows one Short after the other. For a moment it still shows the last one at the address of the next. @param {Element} panel @param {Location} page */
function readShortsPage(panel, page) {
  const short = videoOf(page.href, textOf(panel.querySelector('h1, h2')), panel);
  const last = lastShort.get(panel);
  if (!short || (last && last.key !== short.key && last.text === short.text && last.author === short.author)) return null;
  lastShort.set(panel, short);
  return short;
}

/** The name of a channel that answers below its own video stands in a badge. @param {Element} post @returns {PostParts|null} */
function readWritten(post) {
  const [link] = /** @type {HTMLAnchorElement[]} */ (partsOf(post, 'a[href*="lc="], a[href*="/post/"]'));
  const text = textOf(shownIn(post, '#content-text, #home-content-text'));
  const identity = link && identityOfPage(link.href);
  if (!identity || !text) return null;
  return { ...identity, ...personOf(shownIn(post, '#author-text, #author-comment-badge #text')), text, ad: false, image: '' };
}

/** Channels that made a video together have a place of their own; on the page of the video they are a button in it. @param {Element} post @returns {Pick<PostParts, 'author'|'authorUrl'>} */
function channelOf(post) {
  const name = shownIn(post, '#attributed-channel-name, #attributed-channel-name a, ytd-channel-name #text, yt-reel-channel-bar-view-model a, #byline');
  if (name) return personOf(name);
  // The lines below a title: the channel, then views and age. On the pages of a channel its name is left out.
  const lines = post.querySelectorAll('yt-content-metadata-view-model > :has(> [dir="auto"])');
  return lines.length > 1 ? personOf(lines[0].querySelector('[dir="auto"]')) : channelOfPage(post);
}

/** @param {Element} post */
function channelOfPage(post) {
  const header = post.closest('ytd-browse')?.querySelector('yt-page-header-view-model');
  const handle = Array.from(header?.querySelectorAll('[dir="auto"]') ?? [], (part) => textOf(part)).find((text) => text.startsWith('@'));
  return handle ? { author: textOf(header?.querySelector('h1')), authorUrl: `https://www.youtube.com/${handle}` } : { author: '', authorUrl: '' };
}

/** @param {Element|null|undefined} name */
function personOf(name) {
  const link = /** @type {HTMLAnchorElement|null|undefined} */ (name?.closest(CHANNEL) ?? name?.querySelector(CHANNEL));
  return { author: textOf(name), authorUrl: link?.href.replace(/\/shorts$/, '') ?? '' };
}
