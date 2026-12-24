/**
 * What makes two sightings of a post the same post. Shared by the page reader, the worker and the import.
 *
 * A key names a post on its site: 'li:urn:li:activity:7…', 'li:job:4…', 'x:1…', 'yt:<video>', 'yt:c:<comment>',
 * 'fb:…', 'ig:<code>', 'gh:/owner/repository', 'md:<hex>', 'hn:<item>'. A post of another site is named by its own
 * address, 'u:https://…'. Only a post without any address is named by its words, 't:…': such a key is weak, and a
 * better one replaces it when the post is seen again. These are the keys 0.11.0 stored.
 */
import { foldText, hashText } from './text.js';
import { siteOf } from './sites.js';

/** @typedef {{ key: string, url: string }} Identity */

const GITHUB_PAGES = new Set(['about', 'apps', 'codespaces', 'collections', 'customer-stories', 'dashboard', 'enterprise',
  'events', 'explore', 'features', 'issues', 'login', 'marketplace', 'new', 'notifications', 'organizations', 'orgs',
  'pricing', 'pulls', 'search', 'security', 'settings', 'signup', 'site', 'solutions', 'sponsors', 'topics', 'trending', 'users']);

const FACEBOOK_POST = [/\/posts\/(?:[^/]+\/)?(pfbid\w+|\d+)/, /\/videos\/(?:[^/]+\/)?(\d+)/, /\/reel\/(\d+)/, /\/permalink\/(\d+)/,
  /[?&]story_fbid=(pfbid\w+|\d+)/, /[?&]fbid=(\d+)/, /\/watch\/?\?(?:.*&)?v=(\d+)/];
const FACEBOOK_PARAMETERS = ['story_fbid', 'id', 'fbid', 'v'];

/** Address parts that only say where a visitor came from. */
const TRACKING = /^(?:utm_\w+|fbclid|gclid|igsh|igshid|mc_[ce]id|ref|ref_src|ref_url|s|si|spm|source|src|trk|trackingId|lipi|feature)$/;

/**
 * An address without its fragment, tracking parameters and trailing slash.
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
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  url.hash = '';
  url.username = '';
  url.password = '';
  return `${url.origin}${url.pathname.replace(/\/+$/, '') || '/'}${url.search}`;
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
      match = found(/^\/feed\/update\/(urn:li:(?:activity|share|ugcPost):\d+)/i);
      if (match) return { key: `li:${match[1]}`, url: `https://www.linkedin.com/feed/update/${match[1]}/` };
      match = found(/^\/posts\/[^/]*?[-_](activity|share|ugcPost)-(\d{10,})/i);
      if (match) return { key: `li:urn:li:${match[1]}:${match[2]}`, url: `https://www.linkedin.com/feed/update/urn:li:${match[1]}:${match[2]}/` };
      match = found(/^\/jobs\/view\/(?:[^/]*-)?(\d+)/) || /[?&]currentJobId=(\d+)/.exec(url.search);
      return match ? { key: `li:job:${match[1]}`, url: `https://www.linkedin.com/jobs/view/${match[1]}/` } : null;
    case 'x.com':
      match = found(/^\/(\w{1,30})\/status(?:es)?\/(\d+)/);
      return match ? { key: `x:${match[2]}`, url: `https://x.com/${match[1]}/status/${match[2]}` } : null;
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
      match = found(/\/(p|reel|tv)\/([\w-]+)/);
      return match ? { key: `ig:${match[2]}`, url: `https://www.instagram.com/${match[1]}/${match[2]}/` } : null;
    case 'github.com':
      match = found(/^\/([\w.-]+)\/([\w.-]+)(\/(?:issues|pull|discussions)\/\d+|\/releases\/tag\/[^/]+)?\/?$/);
      if (!match || GITHUB_PAGES.has(match[1].toLowerCase())) return null;
      path = `/${match[1]}/${match[2]}${match[3] || ''}`;
      return { key: `gh:${path.toLowerCase()}`, url: `https://github.com${path}` };
    case 'medium.com':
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

/** The identity of a post that has no address. @param {string} text @returns {Identity} */
export function identityOfText(text) {
  return { key: `t:${hashText(foldText(text).slice(0, 400))}`, url: '' };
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

/** Names what was written and by whom, wherever it was seen. @param {string} text @param {string} author */
export function contentKeyOf(text, author) {
  return hashText(`${foldText(author)}\n${foldText(text)}`);
}
