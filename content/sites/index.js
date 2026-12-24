/** Every site the page reader knows. */
import { isWithin, normalizeHost } from '../../lib/sites.js';
import { everywhere } from './everywhere.js';
import { facebook } from './facebook.js';
import { github } from './github.js';
import { hackerNews } from './hacker-news.js';
import { instagram } from './instagram.js';
import { linkedin } from './linkedin.js';
import { medium } from './medium.js';
import { x } from './x.js';
import { youtube } from './youtube.js';

const KNOWN_SITES = [linkedin, x, facebook, instagram, youtube, medium, github, hackerNews];

/** @param {string} host as the browser reports it @returns {import('../site.js').PageSite} */
export function siteFor(host) {
  const normalized = normalizeHost(host);
  const site = KNOWN_SITES.find(({ hosts }) => hosts.some((covered) => isWithin(normalized, covered)));
  // The other hosts of GitHub, blog.github.com for example, hold no repositories.
  return !site || (site === github && normalized !== 'github.com') ? everywhere : site;
}
