/**
 * Which sites are read. One table for the manifest, the worker, the page reader and the panel
 * (test/manifest.test.js checks that the manifest says the same).
 */

/**
 * @typedef {object} Site
 * @property {string} host              what a person calls it, and the `site` of its posts
 * @property {string} name
 * @property {readonly string[]} pages  match patterns of its pages
 * @property {readonly string[]} images match patterns of the servers its preview pictures come from
 */

/** @type {readonly Site[]} */
export const DEFAULT_SITES = Object.freeze([
  { host: 'linkedin.com', name: 'LinkedIn', pages: ['https://*.linkedin.com/*'], images: ['https://media.licdn.com/*'] },
  { host: 'x.com', name: 'X', pages: ['https://x.com/*', 'https://*.x.com/*', 'https://twitter.com/*', 'https://*.twitter.com/*'], images: ['https://pbs.twimg.com/*'] },
  { host: 'facebook.com', name: 'Facebook', pages: ['https://*.facebook.com/*'], images: ['https://*.fbcdn.net/*'] },
  { host: 'instagram.com', name: 'Instagram', pages: ['https://*.instagram.com/*'], images: ['https://*.cdninstagram.com/*', 'https://*.fbcdn.net/*'] },
  { host: 'youtube.com', name: 'YouTube', pages: ['https://*.youtube.com/*'], images: ['https://i.ytimg.com/*'] },
  { host: 'medium.com', name: 'Medium', pages: ['https://medium.com/*', 'https://*.medium.com/*'], images: ['https://miro.medium.com/*'] },
  { host: 'github.com', name: 'GitHub', pages: ['https://github.com/*'], images: ['https://opengraph.githubassets.com/*', 'https://repository-images.githubusercontent.com/*'] },
  { host: 'news.ycombinator.com', name: 'Hacker News', pages: ['https://news.ycombinator.com/*'], images: [] }
].map((site) => Object.freeze({ ...site, pages: Object.freeze(site.pages), images: Object.freeze(site.images) })));

/** The pattern a person allows when they switch on "every website". */
export const EVERY_PAGE = Object.freeze(['https://*/*', 'http://*/*']);

const LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;

/**
 * Reads a host name out of what a person typed or a page reported: an address, 'www.example.com', '*.example.com'.
 * @param {unknown} value
 * @returns {string} lower-case host without 'www.', with x.com for twitter.com, '' when it is not a host name
 */
export function normalizeHost(value) {
  let host = String(value ?? '').trim().toLowerCase();
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#]/)[0].replace(/^[^@]*@/, '');
  host = host.replace(/:\d+$/, '').replace(/^\*\./, '').replace(/\.+$/, '').replace(/^www\./, '');
  if (host === 'localhost') return host;
  // The browser has another name for a host with other letters: 'bücher.de' is 'xn--bcher-kva.de'.
  if (/[^\0-\x7F]/.test(host) && URL.canParse(`https://${host}`)) host = new URL(`https://${host}`).hostname;
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return '';
  return host.replace(/(^|\.)twitter\.com$/, '$1x.com');
}

/**
 * Whether a host is no website but the end of many: 'co.uk', of shops and of banks. Only the common ones are known here;
 * gov.uk and net.hr are websites.
 * @param {string} host normalized
 */
export const isSharedEnding = (host) => /^(?:ac|co|com|edu|ltd|nom|or|org|plc|sch)\.[a-z]{2}$/.test(host);

/** @param {string} host @param {string} parent both normalized */
export function isWithin(host, parent) {
  return host === parent || (parent !== '' && host.endsWith(`.${parent}`));
}

/** @param {string} host normalized @returns {Site|undefined} the default site this host belongs to */
export function defaultSiteOf(host) {
  return DEFAULT_SITES.find((site) => isWithin(host, site.host));
}

/**
 * The `site` of a post: 'm.facebook.com' and 'web.facebook.com' are facebook.com, other hosts stay themselves.
 * @param {string} host as the browser reports it
 */
export function siteOf(host) {
  const normalized = normalizeHost(host);
  const site = defaultSiteOf(normalized);
  return site ? site.host : normalized;
}

/** Beginnings of a host that lead to the same site: for phones, and for a language or a country ('de.linkedin.com', 'pt-br.facebook.com'). */
const OTHER_DOOR = /^(?:m|mobile|touch|mbasic|web|free|[a-z]{2}(?:-[a-z]{2})?)$/;

/**
 * What a person means who names a host: 'm.facebook.com' is Facebook, but 'music.youtube.com' is only a part of YouTube,
 * and 'ada.medium.com' one blog on Medium.
 * @param {string} host as it was typed, or an address
 */
export function siteMeantBy(host) {
  const normalized = normalizeHost(host);
  const site = defaultSiteOf(normalized);
  if (!site || site.host === 'medium.com') return normalized;
  const labels = normalized.slice(0, -site.host.length).split('.').filter(Boolean);
  return labels.every((label) => OTHER_DOOR.test(label)) ? site.host : normalized;
}

/**
 * Whether pages of this host are read. The most specific entry decides.
 * @param {string} host
 * @param {{ sites: { host: string, enabled: boolean }[], everySite: boolean }} settings
 */
export function isReadable(host, { sites, everySite }) {
  const normalized = normalizeHost(host);
  if (!normalized) return false;
  let best = null;
  for (const site of sites) {
    if (isWithin(normalized, site.host) && (!best || site.host.length > best.host.length)) best = site;
  }
  return best ? best.enabled : everySite;
}

/** Match patterns of a site a person added. @param {string} host normalized */
export function pagesOf(host) {
  const site = DEFAULT_SITES.find((candidate) => candidate.host === host);
  if (site) return site.pages;
  return host === 'localhost' ? ['http://localhost/*'] : [`https://${host}/*`, `https://*.${host}/*`, `http://${host}/*`, `http://*.${host}/*`];
}
