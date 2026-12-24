/** Which sites are read, and what a person means by a name they type. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SITES, defaultSiteOf, isReadable, isSharedEnding, isWithin, normalizeHost, pagesOf, siteMeantBy, siteOf } from '../lib/sites.js';
import { defaultSettings } from '../lib/settings/settings.js';

describe('a host name', () => {
  it.each([
    ['example.com', 'example.com'],
    ['  WWW.Example.com  ', 'example.com'],
    ['https://www.example.com/blog?a=1#top', 'example.com'],
    ['http://example.com:8080/', 'example.com'],
    ['//example.com', ''],
    ['*.example.com', 'example.com'],
    ['example.com.', 'example.com'],
    ['blog.example.co.uk', 'blog.example.co.uk'],
    ['example.com/r/robots', 'example.com'],
    ['twitter.com', 'x.com'],
    ['https://mobile.twitter.com/home', 'mobile.x.com'],
    ['help.twitter.com', 'help.x.com'],
    ['nottwitter.com', 'nottwitter.com'],
    ['localhost:3000', 'localhost']
  ])('%s is read as "%s"', (typed, host) => {
    expect(normalizeHost(typed)).toBe(host);
  });

  it('is the one the browser uses, also when it has other letters', () => {
    for (const host of ['bücher.de', 'München.example', '番茄.example.com', 'বাগান.example']) {
      expect(normalizeHost(host), host).toBe(new URL(`https://${host}`).hostname);
      expect(normalizeHost(new URL(`https://${host}`).hostname)).toBe(normalizeHost(host));
    }
  });

  it.each(['', '   ', 'reddit', 'not a url', 'exa mple.com', '-example.com', 'example..com', '.com', 'https://', '@ada', 'exam_ple.com', '<b>.com', null, undefined, 42, {}])('%j is none', (typed) => {
    expect(normalizeHost(typed)).toBe('');
  });
});

describe('the end that many websites share', () => {
  it.each(['co.uk', 'ac.uk', 'com.au', 'co.jp', 'or.at', 'com.br'])('%s is no website', (host) => expect(isSharedEnding(host)).toBe(true));
  it.each(['gov.uk', 'net.hr', 'x.com', 'shop.co.uk', 'web.de', 'co.example', 'medium.com', ''])('%s may be one', (host) => expect(isSharedEnding(host)).toBe(false));
});

describe('the site of a post', () => {
  it('is the known site for all its hosts, and the host itself elsewhere', () => {
    expect(['www.linkedin.com', 'de.linkedin.com', 'm.facebook.com', 'web.facebook.com', 'twitter.com', 'ada.medium.com', 'm.youtube.com', 'news.ycombinator.com'].map(siteOf))
      .toEqual(['linkedin.com', 'linkedin.com', 'facebook.com', 'facebook.com', 'x.com', 'medium.com', 'youtube.com', 'news.ycombinator.com']);
    expect(['blog.example.com', 'ycombinator.com', 'notfacebook.com', 'facebook.com.example.com', ''].map(siteOf)).toEqual(['blog.example.com', 'ycombinator.com', 'notfacebook.com', 'facebook.com.example.com', '']);
  });

  it('is what a person means by another door to it, but not by a part of it', () => {
    const meant = (/** @type {string[]} */ ...hosts) => hosts.map(siteMeantBy);
    expect(meant('https://m.facebook.com/ada', 'pt-br.facebook.com', 'en-gb.m.facebook.com', 'uk.linkedin.com', 'mobile.twitter.com', 'youtube.com', 'https://news.ycombinator.com/item?id=1'))
      .toEqual(['facebook.com', 'facebook.com', 'facebook.com', 'linkedin.com', 'x.com', 'youtube.com', 'news.ycombinator.com']);
    const parts = ['music.youtube.com', 'gist.github.com', 'news.linkedin.com', 'business.facebook.com', 'de-de.business.facebook.com', 'ada.medium.com', 'al.medium.com', 'medium.com', 'blog.example.com', 'm.example.com'];
    expect(meant(...parts)).toEqual(parts);
    expect(meant('https://help.twitter.com/en', 'www.medium.com', 'reddit')).toEqual(['help.x.com', 'medium.com', '']);
  });
});

describe('whether pages of a host are read', () => {
  const settings = (/** @type {Record<string, boolean>} */ sites, everySite = false) => ({ everySite, sites: Object.entries(sites).map(([host, enabled]) => ({ host, enabled })) });

  it('is decided by the most specific entry', () => {
    const sites = settings({ 'medium.com': false, 'ada.medium.com': true, 'example.com': true, 'private.example.com': false });
    expect(['medium.com', 'www.medium.com', 'bob.medium.com', 'ada.medium.com', 'example.com', 'blog.example.com', 'private.example.com', 'very.private.example.com', 'myexample.com'].filter((host) => isReadable(host, sites)))
      .toEqual(['ada.medium.com', 'example.com', 'blog.example.com']);
  });

  it('is yes for other hosts only when every website is read', () => {
    expect(isReadable('example.org', settings({ 'example.com': true }))).toBe(false);
    expect(isReadable('example.org', settings({ 'example.com': true }, true))).toBe(true);
    expect(isReadable('example.com', settings({ 'example.com': false }, true))).toBe(false);
    expect(isReadable('', settings({}, true))).toBe(false);
  });

  it('is yes for every default site at first, and for nothing else', () => {
    for (const { host } of DEFAULT_SITES) expect(isReadable(host, defaultSettings()), host).toBe(true);
    expect(isReadable('mobile.twitter.com', defaultSettings())).toBe(true);
    expect(isReadable('example.com', defaultSettings())).toBe(false);
  });
});

describe('the pages of a site', () => {
  it('of a default site belong to that site', () => {
    for (const { host, pages } of DEFAULT_SITES) {
      expect(pagesOf(host)).toBe(pages);
      for (const page of pages) expect(siteOf(/^https:\/\/(?:\*\.)?([^/]+)\/\*$/.exec(page)?.[1] ?? ''), page).toBe(host);
    }
  });

  it('of an added site are the site and everything below it', () => {
    expect(pagesOf('example.com')).toEqual(['https://example.com/*', 'https://*.example.com/*', 'http://example.com/*', 'http://*.example.com/*']);
    expect(pagesOf('localhost')).toEqual(['http://localhost/*']);
  });
});

it('a host is within another one only below a dot', () => {
  expect([isWithin('a.example.com', 'example.com'), isWithin('example.com', 'example.com'), isWithin('myexample.com', 'example.com'), isWithin('example.com', 'a.example.com'), isWithin('example.com', '')]).toEqual([true, true, false, false, false]);
  expect(defaultSiteOf('uk.linkedin.com')?.name).toBe('LinkedIn');
  expect(defaultSiteOf('example.com')).toBe(undefined);
});
