/** The ignore lists: what a person does not want to see, typed or pasted by them. */
import { describe, expect, it } from 'vitest';
import { compileIgnoreRules } from '../lib/matching/ignore.js';

const post = {
  key: 'li:urn:li:activity:7212345678901234567', site: 'linkedin.com', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567',
  author: 'Ada Example', authorUrl: 'https://www.linkedin.com/in/ada-example', text: 'We don’t sell robots any more.'
};
/** Why a post is ignored, '' when it is not. @param {object} lists @param {object} [fields] */
const reason = (lists, fields) => compileIgnoreRules({ authors: [], sites: [], topics: [], words: [], links: [], ...lists }).reasonOf(/** @type {any} */ ({ ...post, ...fields }));

it('nothing is ignored without a list', () => {
  expect(reason({})).toBe('');
});

describe('ignored authors', () => {
  it('are found however their name is written', () => {
    for (const name of ['Ada Example', 'ada  example', '𝗔𝗱𝗮 𝗘𝘅𝗮𝗺𝗽𝗹𝗲']) expect(reason({ authors: [name] }), name).toBe('author');
    // What nobody sees in a name, and the apostrophe of another keyboard.
    for (const [typed, shown] of [["Ada's Kitchen", 'Ada’s Kitchen'], ['Ada Example', 'Ada\u200b Example\u200e']]) expect(reason({ authors: [typed] }, { author: shown }), shown).toBe('author');
  });

  it('are not other people with a similar name, or posts without a known author', () => {
    expect(reason({ authors: ['Ada'] })).toBe('');
    expect(reason({ authors: ['Ada Examples'] })).toBe('');
    expect(reason({ authors: [''] }, { author: '' })).toBe('');
  });
});

describe('ignored sites', () => {
  it('cover their subdomains, but not sites that only end alike', () => {
    expect(reason({ sites: ['linkedin.com'] })).toBe('site');
    expect(reason({ sites: ['example.com'] }, { site: 'news.example.com' })).toBe('site');
    expect(reason({ sites: ['example.com'] }, { site: 'myexample.com' })).toBe('');
    expect(reason({ sites: ['news.example.com'] }, { site: 'example.com' })).toBe('');
  });

  it('can be a part of a known site: one blog on Medium', () => {
    const story = { site: 'medium.com', url: 'https://ada.medium.com/tomatoes-0123456789ab', key: 'md:0123456789ab' };
    expect(reason({ sites: ['ada.medium.com'] }, story)).toBe('site');
    expect(reason({ sites: ['bob.medium.com'] }, story)).toBe('');
    expect(reason({ sites: ['ada.medium.com'] }, { ...story, url: '' })).toBe('');
  });

  it('can be a part of any known site, and then leave the rest of it alone', () => {
    const video = { key: 'yt:dQw4w9WgXcQ', site: 'youtube.com', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', authorUrl: 'https://www.youtube.com/@ada' };
    for (const site of ['music.youtube.com', 'gist.github.com', 'help.x.com']) expect(reason({ sites: [site] }, video), site).toBe('');
    for (const link of ['https://music.youtube.com/', 'https://studio.youtube.com']) expect(reason({ links: [link] }, video), link).toBe('');
    // A link to the same video on another part of the site is a link to that video.
    expect(reason({ links: ['https://music.youtube.com/watch?v=dQw4w9WgXcQ'] }, video)).toBe('link');
  });
});

describe('ignored links', () => {
  it('cover a person, however the address was copied', () => {
    for (const link of ['https://www.linkedin.com/in/ada-example', 'https://www.linkedin.com/in/ada-example/', 'linkedin.com/in/ada-example', 'www.linkedin.com/in/Ada-Example',
      'http://linkedin.com/in/ada-example?trk=public_profile', 'https://uk.linkedin.com/in/ada-example', 'https://www.linkedin.com/in/ada-example#about']) {
      expect(reason({ links: [link] }), link).toBe('link');
    }
    const onX = { url: 'https://x.com/ada_example/status/1', authorUrl: 'https://x.com/ada_example', site: 'x.com', key: 'x:1' };
    for (const link of ['https://twitter.com/ada_example', 'https://mobile.twitter.com/Ada_Example', 'x.com/ada_example']) expect(reason({ links: [link] }, onX), link).toBe('link');
    const onFacebook = { url: 'https://www.facebook.com/ada.example/posts/123', authorUrl: 'https://www.facebook.com/ada.example', site: 'facebook.com', key: 'fb:123' };
    expect(reason({ links: ['https://m.facebook.com/ada.example'] }, onFacebook)).toBe('link');
  });

  it('do not cover somebody whose address only begins alike', () => {
    expect(reason({ links: ['https://www.linkedin.com/in/ada'] })).toBe('');
    expect(reason({ links: ['https://www.linkedin.com/in/ada-example-2'] })).toBe('');
  });

  it('cover a post under every address it has', () => {
    for (const link of [post.url, `${post.url}/?utm_source=share`, 'https://www.linkedin.com/posts/ada-example_robots-activity-7212345678901234567-AbCd', 'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7212345678901234567']) {
      expect(reason({ links: [link] }), link).toBe('link');
    }
    const video = { key: 'yt:dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', authorUrl: '', site: 'youtube.com' };
    for (const link of ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=42']) expect(reason({ links: [link] }, video), link).toBe('link');
    expect(reason({ links: ['https://www.youtube.com/watch?v=dQw4w9WgXc'] }, video)).toBe('');
  });

  it('cover everything below an address', () => {
    const article = { key: 'u:https://example.com/blog/2026/tomatoes', url: 'https://example.com/blog/2026/tomatoes', authorUrl: '', site: 'example.com' };
    for (const link of ['https://example.com/blog', 'example.com/blog/2026/', 'example.com']) expect(reason({ links: [link] }, article), link).toBe('link');
    expect(reason({ links: ['https://example.com/blo'] }, article)).toBe('');
    const reply = { key: 'u:https://example.com/t/5#post-7', url: 'https://example.com/t/5#post-7', authorUrl: '', site: 'example.com' };
    expect(reason({ links: ['https://example.com/t/5'] }, reply)).toBe('link');
    const comment = { key: 'yt:c:Ug1', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=Ug1', authorUrl: '', site: 'youtube.com' };
    expect(reason({ links: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'] }, comment)).toBe('link');
  });

  it('that say nothing cover nothing, not even posts without an address', () => {
    for (const link of ['', 'reddit', 'not a url', 'javascript:alert(1)']) {
      expect(reason({ links: [link] }), link).toBe('');
      expect(reason({ links: [link] }, { url: '', authorUrl: '' }), link).toBe('');
    }
  });
});

describe('ignored words', () => {
  it('are looked for in the text, as whole words', () => {
    expect(reason({ words: ['ROBOTS'] })).toBe('word');
    expect(reason({ words: ["don't sell"] })).toBe('word');
    expect(reason({ words: ['robot'] })).toBe('');
    expect(reason({ words: ['Ada'] })).toBe('');
  });
});

it('ignored topics cover posts with that topic, not those without one', () => {
  const { isIgnoredTopic } = compileIgnoreRules({ authors: [], sites: [], topics: ['t2'], words: [], links: [] });
  expect([isIgnoredTopic('t2'), isIgnoredTopic('t3'), isIgnoredTopic(null)]).toEqual([true, false, false]);
});

it('long lists on a full collection do not hold up the panel', () => {
  const posts = Array.from({ length: 2_000 }, (_, i) => ({ ...post, key: `x:${i}`, url: `https://x.com/person${i}/status/${i}`, authorUrl: `https://x.com/person${i}`, text: `Post number ${i} about gardens, trains and music. `.repeat(8) }));
  const list = (/** @type {string} */ start) => Array.from({ length: 50 }, (_, i) => `${start}${i}`);
  const rules = compileIgnoreRules({ authors: list('Somebody '), sites: list('site').map((name) => `${name}.example.com`), topics: [], words: [...list('garden'), ...list('number 1 about trains ')], links: list('https://x.com/somebody') });
  const rounds = [1, 2, 3].map(() => {
    const start = performance.now();
    expect(posts.filter((one) => rules.reasonOf(one) !== '')).toHaveLength(0);
    return performance.now() - start;
  });
  // The best round: this computer may be busy with something else. A full collection has five times as many posts.
  expect(5 * Math.min(...rounds)).toBeLessThan(1500);
});
