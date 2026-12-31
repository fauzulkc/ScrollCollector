/**
 * What makes two sightings of a post the same post. Shared by the page reader, the worker and the import.
 *
 * A key names a post on its site: 'li:urn:li:activity:7…', 'li:job:4…', 'x:1…', 'yt:<video>', 'yt:c:<comment>',
 * 'fb:…', 'ig:<code>', 'gh:/owner/repository', 'md:<hex>', 'hn:<item>'. A post of another site is named by its own
 * address, 'u:https://…'. Only a post without any address is named by its author and its words, 't:…': such a key is
 * weak, and a better one replaces it when the post is seen again. The others are the keys 0.11.0 stored.
 */
import { foldText, hashText } from './text.js';
import { normalizeHost, siteOf } from './sites.js';

/** @typedef {{ key: string, url: string }} Identity */

const GITHUB_PAGES = new Set(['about', 'account', 'apps', 'codespaces', 'collections', 'contact', 'copilot', 'customer-stories', 'dashboard',
  'discussions', 'enterprise', 'events', 'explore', 'features', 'issues', 'join', 'login', 'marketplace', 'mcp', 'models', 'new', 'notifications',
  'organizations', 'orgs', 'partners', 'pricing', 'pulls', 'readme', 'resources', 'search', 'security', 'settings', 'signup', 'site', 'solutions',
  'sponsors', 'stars', 'team', 'topics', 'trending', 'users']);

const FACEBOOK_POST = [/\/posts\/(?:[^/]+\/)?(pfbid\w+|\d+)/, /\/videos\/(?:[^/]+\/)?(\d+)/, /\/reel\/(\d+)/, /\/permalink\/(\d+)/,
  /[?&]story_fbid=(pfbid\w+|\d+)/, /[?&]fbid=(\d+)/, /\/watch(?:\/live)?\/?\?(?:.*&)?v=(\d+)/];
const FACEBOOK_PARAMETERS = ['story_fbid', 'id', 'fbid', 'v'];

/** Address parts that only say where a visitor came from. */
const TRACKING = /^(?:utm_\w+|\w*clid|msclkid|__\w+(?:\[\d*\]|%5B\d*%5D)?|_hs\w+|mibextid|igsh|igshid|mc_[ce]id|ref|ref_src|ref_url|s|si|spm|source|src|trk|trackingId|lipi|feature)$/;

/**
 * An address without its fragment, tracking parameters and trailing slash. The rest stays as the site wrote it.
 * @param {string} address
 * @returns {string} '' when it is not a web address
 */
export function cleanUrl(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  const search = url.search.slice(1).split('&').filter((part) => !TRACKING.test(part.split('=')[0])).join('&');
  return `${url.origin}${url.pathname.replace(/\/+$/, '') || '/'}${search && `?${search}`}`;
}

/**
 * The address a person typed or pasted, with or without https://.
 * @param {string} text
 * @returns {string} '' when it is none
 */
export function typedAddress(text) {
  if (/^[^/]*@/.test(text)) return ''; // of a mailbox
  const address = cleanUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  return normalizeHost(address) && address;
}

/**
 * The post an address leads to, for addresses that certainly name one post of a known site. Profiles, company
 * pages, feeds and the addresses of other sites give null.
 * @param {string} address absolute
 * @returns {Identity|null}
 */
export function identityOfUrl(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* an address with a stray percent sign: use it as it is */
  }
  const found = (/** @type {RegExp} */ pattern) => pattern.exec(path);
  let match;
  switch (siteOf(url.hostname)) {
    case 'linkedin.com':
      match = found(/^\/feed\/update\/urn:li:(activity|share|ugcPost):(\d+)/i) || found(/^\/posts\/[^/]*?[-_](activity|share|ugcPost)-(\d{10,})/i);
      if (match) {
        const kind = match[1].toLowerCase();
        const name = `urn:li:${kind === 'ugcpost' ? 'ugcPost' : kind}:${match[2]}`;
        return { key: `li:${name}`, url: `https://www.linkedin.com/feed/update/${name}/` };
      }
      match = found(/^\/jobs\/view\/(?:[^/]*-)?(\d+)/) || /[?&]currentJobId=(\d+)/.exec(url.search);
      return match ? { key: `li:job:${match[1]}`, url: `https://www.linkedin.com/jobs/view/${match[1]}/` } : null;
    case 'x.com':
      match = found(/^\/(?:i\/web|(\w{1,30}))\/status(?:es)?\/(\d+)/);
      return match ? { key: `x:${match[2]}`, url: `https://x.com/${match[1] ?? 'i'}/status/${match[2]}` } : null;
    case 'youtube.com': {
      const video = url.searchParams.get('v') || '';
      const comment = url.searchParams.get('lc') || '';
      if (path === '/watch' && /^[\w-]{1,64}$/.test(video)) {
        const page = `https://www.youtube.com/watch?v=${video}`;
        return comment ? { key: `yt:c:${comment}`, url: `${page}&lc=${encodeURIComponent(comment)}` } : { key: `yt:${video}`, url: page };
      }
      match = found(/^\/(?:shorts|live)\/([\w-]{1,64})/);
      return match ? { key: `yt:${match[1]}`, url: `https://www.youtube.com${match[0]}` } : null;
    }
    case 'facebook.com':
      for (const pattern of FACEBOOK_POST) {
        match = pattern.exec(path + url.search);
        if (!match) continue;
        const page = new URL(url.origin + url.pathname);
        for (const name of FACEBOOK_PARAMETERS) if (url.searchParams.has(name)) page.searchParams.set(name, url.searchParams.get(name) || '');
        return { key: `fb:${match[1]}`, url: page.href };
      }
      return null;
    case 'instagram.com':
      match = found(/\/(p|reel|tv)s?\/(?!audio\/)([\w-]+)/);
      return match ? { key: `ig:${match[2]}`, url: `https://www.instagram.com/${match[1]}/${match[2]}/` } : null;
    case 'github.com':
      // A release that is not published yet has an address that begins with "untagged-".
      match = found(/^\/([\w.-]+)\/([\w.-]+)(\/(?:issues|pull|discussions)\/\d+|\/releases\/tag\/(?!untagged-)[^/]+)?\/?$/);
      if (!match || GITHUB_PAGES.has(match[1].toLowerCase()) || normalizeHost(url.hostname) !== 'github.com') return null;
      path = `/${match[1]}/${match[2]}${match[3] || ''}`;
      return { key: `gh:${path.toLowerCase()}`, url: `https://github.com${path}` };
    case 'medium.com':
      // The name of a person and of a list can end like that of a story.
      if (found(/^\/@[^/]+\/?$|\/list\//)) return null;
      match = found(/-([0-9a-f]{10,12})\/?$/) || found(/^\/p\/([0-9a-f]{10,12})\/?$/);
      return match ? { key: `md:${match[1]}`, url: url.origin + url.pathname.replace(/\/$/, '') } : null;
    case 'news.ycombinator.com':
      match = path === '/item' ? /[?&]id=(\d+)/.exec(url.search) : null;
      return match ? { key: `hn:${match[1]}`, url: `https://news.ycombinator.com/item?id=${match[1]}` } : null;
    default:
      return siteOf(url.hostname) === 'youtu.be' && /^\/[\w-]{6,64}$/.test(path)
        ? { key: `yt:${path.slice(1)}`, url: `https://www.youtube.com/watch?v=${path.slice(1)}` }
        : null;
  }
}

/**
 * The identity of a post of any site from its own address: the known sites' keys, else the address itself.
 * @param {string} address
 * @returns {Identity|null}
 */
export function identityOfPage(address) {
  const known = identityOfUrl(address);
  if (known) return known;
  const url = cleanUrl(address);
  return url ? { key: `u:${url}`, url } : null;
}

/** The identity of a post that has no address. @param {string} text @param {string} author '' when unknown @returns {Identity} */
export function identityOfText(text, author) {
  return { key: `t:${contentKeyOf(text, author)}`, url: '' };
}

/** A weak key says little: it is made from the words, or from a token that changes. @param {string} key */
export function isWeakKey(key) {
  return key.startsWith('t:') || key.startsWith('li:card:');
}

/**
 * Whether two keys can belong to one post, given that the words and the author are the same. Two different good keys
 * are two posts, except on LinkedIn, which gives one post an activity number and a share number.
 * @param {string} key
 * @param {string} other
 */
export function isSamePost(key, other) {
  if (isWeakKey(key) || isWeakKey(other)) return true;
  const kind = (/** @type {string} */ value) => /^li:urn:li:(\w+):/.exec(value)?.[1];
  return Boolean(kind(key) && kind(other) && kind(key) !== kind(other));
}

/** So many characters of a text name it. Pages that show the beginning of a long post show more than that. */
const NAMING = 400;

/** Names what was written and by whom, wherever it was seen, and however much of it. @param {string} text @param {string} author */
export function contentKeyOf(text, author) {
  return hashText(`${foldText(author)}\n${foldText(text).slice(0, NAMING)}`);
}

/** So many characters in a row stand in two texts only when one of them repeats the other. */
const PIECES = /[^]{12}/g;

/** Whether two texts say mostly the same, whatever else is around it: half of the shorter one is in the other. @param {string} text @param {string} other */
export function isMostlySameText(text, other) {
  const [short, long] = [text, other].map(foldText).sort((a, b) => a.length - b.length);
  const pieces = short.match(PIECES) ?? [short];
  return pieces.filter((piece) => long.includes(piece)).length >= pieces.length / 2;
}

/** Whether two texts can be one: a page may show only the beginning, and dots after it. @param {string} text @param {string} other */
export function isSameText(text, other) {
  const [short, long] = [text, other].map((words) => foldText(words).replace(/ ?\.{3}$/, '')).sort((a, b) => a.length - b.length);
  return long.startsWith(short);
}
