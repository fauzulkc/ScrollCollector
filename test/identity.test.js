/** Which addresses are which post. A post must be found again under every address it has, and no other post under it. */
import { describe, expect, it } from 'vitest';
import { cleanUrl, contentKeyOf, identityOfPage, identityOfText, identityOfUrl, isSamePost, isSameText, isWeakKey, typedAddress } from '../lib/identity.js';

/** Every form of an address leads to one key and one address to open. @type {Record<string, { key: string, url: string, forms: string[] }[]>} */
const POSTS = {
  LinkedIn: [
    {
      key: 'li:urn:li:activity:7212345678901234567', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/',
      forms: [
        'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567',
        'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/?utm_source=share&utm_medium=member_desktop',
        'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7212345678901234567/',
        'https://de.linkedin.com/feed/update/urn:li:activity:7212345678901234567?trk=public_post',
        'https://www.linkedin.com/posts/ada-example_robots-gardens-activity-7212345678901234567-AbCd?rcm=ACoAAA',
        'https://www.linkedin.com/posts/ada-example_%E7%95%AA%E8%8C%84-activity-7212345678901234567-AbCd/',
        'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A7212345678901234567%2C7212345678901234999%29'
      ]
    },
    { key: 'li:urn:li:share:7212345678901234568', url: 'https://www.linkedin.com/feed/update/urn:li:share:7212345678901234568/', forms: ['https://www.linkedin.com/feed/update/urn:li:share:7212345678901234568/', 'https://www.linkedin.com/posts/ada_x-share-7212345678901234568-AbCd'] },
    {
      key: 'li:urn:li:ugcPost:7212345678901234569', url: 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7212345678901234569/',
      forms: ['https://www.linkedin.com/feed/update/urn:li:ugcPost:7212345678901234569', 'https://www.linkedin.com/posts/ada_x-ugcPost-7212345678901234569-AbCd', 'https://www.linkedin.com/posts/ada_x-ugcpost-7212345678901234569-AbCd']
    },
    {
      key: 'li:job:4012345678', url: 'https://www.linkedin.com/jobs/view/4012345678/',
      forms: ['https://www.linkedin.com/jobs/view/4012345678/?alternateChannel=search', 'https://nl.linkedin.com/jobs/view/baker-at-example-2-4012345678', 'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678', 'https://www.linkedin.com/jobs/search/?keywords=baker&currentJobId=4012345678&start=25']
    }
  ],
  X: [
    {
      key: 'x:1801234567890123456', url: 'https://x.com/ada_example/status/1801234567890123456',
      forms: ['https://x.com/ada_example/status/1801234567890123456', 'https://twitter.com/ada_example/status/1801234567890123456?s=20&t=AbC', 'https://mobile.twitter.com/ada_example/statuses/1801234567890123456', 'https://www.x.com/ada_example/status/1801234567890123456/photo/1', 'https://x.com/ada_example/status/1801234567890123456/analytics', 'http://x.com/ada_example/status/1801234567890123456#m']
    },
    { key: 'x:1801234567890123457', url: 'https://x.com/i/status/1801234567890123457', forms: ['https://x.com/i/status/1801234567890123457', 'https://x.com/i/web/status/1801234567890123457', 'https://twitter.com/i/web/status/1801234567890123457?s=20'] }
  ],
  YouTube: [
    {
      key: 'yt:dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      forms: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&index=3&t=42s', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&pp=ygU', 'https://youtu.be/dQw4w9WgXcQ?si=AbC&t=10', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&ab_channel=Ada']
    },
    { key: 'yt:a-b_c-d_e-f', url: 'https://www.youtube.com/shorts/a-b_c-d_e-f', forms: ['https://www.youtube.com/shorts/a-b_c-d_e-f?feature=share', 'https://youtube.com/shorts/a-b_c-d_e-f'] },
    { key: 'yt:a-b_c-d_e-g', url: 'https://www.youtube.com/live/a-b_c-d_e-g', forms: ['https://www.youtube.com/live/a-b_c-d_e-g?si=AbC'] },
    { key: 'yt:c:UgxAbC.123', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=UgxAbC.123', forms: ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=UgxAbC.123', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=UgxAbC.123&si=AbC'] }
  ],
  Facebook: [
    { key: 'fb:pfbid0AbCdEf', url: 'https://www.facebook.com/ada.example/posts/pfbid0AbCdEf', forms: ['https://www.facebook.com/ada.example/posts/pfbid0AbCdEf?__cft__[0]=AZX&__tn__=%2CO', 'https://www.facebook.com/ada.example/posts/pfbid0AbCdEf#comments'] },
    { key: 'fb:1234567890', url: 'https://www.facebook.com/groups/77/posts/1234567890/', forms: ['https://www.facebook.com/groups/77/posts/1234567890/?comment_id=5'] },
    { key: 'fb:1234567891', url: 'https://www.facebook.com/groups/77/permalink/1234567891/', forms: ['https://www.facebook.com/groups/77/permalink/1234567891/?mibextid=AbC'] },
    { key: 'fb:1234567892', url: 'https://www.facebook.com/reel/1234567892', forms: ['https://www.facebook.com/reel/1234567892?fs=e&s=AbC'] },
    { key: 'fb:1234567893', url: 'https://www.facebook.com/ada.example/videos/our-garden/1234567893/', forms: ['https://www.facebook.com/ada.example/videos/our-garden/1234567893/?ref=sharing'] },
    { key: 'fb:1234567894', url: 'https://www.facebook.com/watch/?v=1234567894', forms: ['https://www.facebook.com/watch/?v=1234567894&ref=sharing', 'https://www.facebook.com/watch/?ref=saved&v=1234567894'] },
    { key: 'fb:1234567895', url: 'https://www.facebook.com/watch/live/?v=1234567895', forms: ['https://www.facebook.com/watch/live/?ref=watch_permalink&v=1234567895'] },
    { key: 'fb:pfbid0AbCdEg', url: 'https://m.facebook.com/story.php?story_fbid=pfbid0AbCdEg&id=100', forms: ['https://m.facebook.com/story.php?story_fbid=pfbid0AbCdEg&id=100&eav=AbC', 'https://m.facebook.com/story.php?id=100&story_fbid=pfbid0AbCdEg'] },
    { key: 'fb:1234567896', url: 'https://www.facebook.com/photo/?fbid=1234567896', forms: ['https://www.facebook.com/photo/?fbid=1234567896&set=a.1'] }
  ],
  Instagram: [
    { key: 'ig:C8AbC_d-Ef1', url: 'https://www.instagram.com/p/C8AbC_d-Ef1/', forms: ['https://www.instagram.com/p/C8AbC_d-Ef1/?igsh=AbC&img_index=2', 'https://instagram.com/ada.example/p/C8AbC_d-Ef1', 'https://www.instagram.com/p/C8AbC_d-Ef1/liked_by/'] },
    { key: 'ig:C8AbC_d-Ef2', url: 'https://www.instagram.com/reel/C8AbC_d-Ef2/', forms: ['https://www.instagram.com/reel/C8AbC_d-Ef2/?utm_source=ig_web_copy_link', 'https://www.instagram.com/reels/C8AbC_d-Ef2/', 'https://www.instagram.com/ada.example/reel/C8AbC_d-Ef2/'] }
  ],
  GitHub: [
    { key: 'gh:/ada-example/tomato.js', url: 'https://github.com/Ada-Example/Tomato.js', forms: ['https://github.com/Ada-Example/Tomato.js', 'https://github.com/Ada-Example/Tomato.js/?tab=readme-ov-file#install', 'https://www.github.com/Ada-Example/Tomato.js'] },
    { key: 'gh:/ada/tomato/issues/12', url: 'https://github.com/ada/tomato/issues/12', forms: ['https://github.com/ada/tomato/issues/12#issuecomment-99'] },
    { key: 'gh:/ada/tomato/pull/13', url: 'https://github.com/ada/tomato/pull/13', forms: ['https://github.com/ada/tomato/pull/13'] },
    { key: 'gh:/ada/tomato/discussions/14', url: 'https://github.com/ada/tomato/discussions/14', forms: ['https://github.com/ada/tomato/discussions/14'] },
    { key: 'gh:/ada/tomato/releases/tag/v1.2', url: 'https://github.com/ada/tomato/releases/tag/V1.2', forms: ['https://github.com/ada/tomato/releases/tag/V1.2'] }
  ],
  Medium: [
    { key: 'md:0123456789ab', url: 'https://medium.com/@ada/growing-tomatoes-0123456789ab', forms: ['https://medium.com/@ada/growing-tomatoes-0123456789ab?source=home', 'https://medium.com/@ada/growing-tomatoes-0123456789ab/'] },
    { key: 'md:0123456789ac', url: 'https://ada.medium.com/growing-tomatoes-0123456789ac', forms: ['https://ada.medium.com/growing-tomatoes-0123456789ac#4f'] },
    { key: 'md:0123456789ad', url: 'https://medium.com/p/0123456789ad', forms: ['https://medium.com/p/0123456789ad?source=email'] },
    { key: 'md:0123456789ae', url: 'https://medium.com/garden-notes/%E7%95%AA%E8%8C%84-0123456789ae', forms: ['https://medium.com/garden-notes/番茄-0123456789ae'] }
  ],
  'Hacker News': [{ key: 'hn:41234567', url: 'https://news.ycombinator.com/item?id=41234567', forms: ['https://news.ycombinator.com/item?id=41234567', 'https://news.ycombinator.com/item?id=41234567#41234999', 'https://news.ycombinator.com/item?p=2&id=41234567'] }]
};

/** Pages of these sites that are not one post. */
const OTHER_PAGES = [
  'https://www.linkedin.com/feed/', 'https://www.linkedin.com/in/ada-example/', 'https://www.linkedin.com/in/ada-example/recent-activity/all/', 'https://www.linkedin.com/company/example/posts/', 'https://www.linkedin.com/groups/12345/', 'https://www.linkedin.com/jobs/', 'https://www.linkedin.com/pulse/growing-tomatoes-ada-example-abcde',
  'https://x.com/home', 'https://x.com/ada_example', 'https://x.com/ada_example/followers', 'https://x.com/search?q=robots', 'https://x.com/i/lists/1801234567890123456', 'https://x.com/i/communities/1801234567890123456',
  'https://www.youtube.com/', 'https://www.youtube.com/@ada', 'https://www.youtube.com/watch', 'https://www.youtube.com/watch?v=', 'https://www.youtube.com/watch?v=<script>', 'https://www.youtube.com/playlist?list=PL1', 'https://www.youtube.com/channel/UCabcdefghijkl/community', 'https://youtu.be/',
  'https://www.facebook.com/', 'https://www.facebook.com/ada.example', 'https://www.facebook.com/profile.php?id=1000', 'https://www.facebook.com/groups/77', 'https://www.facebook.com/ada.example/photos', 'https://www.facebook.com/watch/', 'https://www.facebook.com/marketplace/item/123',
  'https://www.instagram.com/', 'https://www.instagram.com/ada.example/', 'https://www.instagram.com/reels/', 'https://www.instagram.com/reels/audio/1234567890/', 'https://www.instagram.com/explore/tags/robots/', 'https://www.instagram.com/stories/ada.example/123/',
  'https://github.com/', 'https://github.com/ada', 'https://github.com/ada/tomato/tree/main', 'https://github.com/ada/tomato/blob/main/README.md', 'https://github.com/ada/tomato/issues', 'https://github.com/orgs/example/repositories', 'https://github.com/topics/robots', 'https://github.com/trending/javascript', 'https://github.com/sponsors/ada',
  'https://github.com/ada/tomato/releases/tag/untagged-9c0ffee0a1b2c3d4e5f6', 'https://github.com/stars/ada', 'https://github.com/readme/guides', 'https://github.com/resources/articles', 'https://github.com/copilot/agents', 'https://github.com/account/organizations',
  'https://gist.github.com/ada/0123456789abcdef', 'https://docs.github.com/en/actions',
  'https://medium.com/', 'https://medium.com/@ada', 'https://medium.com/@ada-0123456789ab', 'https://medium.com/tag/robots', 'https://medium.com/@ada/list/tomatoes-0123456789ab', 'https://medium.com/@ada/about', 'https://ada.medium.com/',
  'https://news.ycombinator.com/', 'https://news.ycombinator.com/news', 'https://news.ycombinator.com/item', 'https://news.ycombinator.com/user?id=ada', 'https://news.ycombinator.com/threads?id=12345',
  'https://example.com/ada/status/1801234567890123456', 'https://notx.com/ada/status/1801234567890123456', 'https://x.com.example.com/ada/status/1801234567890123456', 'not an address', '', '/ada/status/1'
];

describe.each(Object.entries(POSTS))('%s', (_, posts) => {
  it.each(posts.map((post) => [post.key, post]))('%s under every address', (key, { url, forms }) => {
    for (const form of forms) expect(identityOfUrl(form), form).toEqual({ key, url });
  });

  it('gives the address to open the same key', () => {
    for (const { key, url } of posts) expect(identityOfUrl(url)).toEqual({ key, url });
  });
});

it.each(OTHER_PAGES)('%s is not one post', (address) => {
  expect(identityOfUrl(address)).toBe(null);
});

describe('a post of any other site', () => {
  it('is named by its own address, however it was linked to', () => {
    const identity = { key: 'u:https://example.com/blog/tomatoes', url: 'https://example.com/blog/tomatoes' };
    for (const form of ['https://example.com/blog/tomatoes', 'https://example.com/blog/tomatoes/', 'https://example.com/blog/tomatoes?utm_source=x&fbclid=AbC#comments', 'https://ada:secret@example.com/blog/tomatoes', 'HTTPS://EXAMPLE.COM/blog/tomatoes']) {
      expect(identityOfPage(form), form).toEqual(identity);
    }
    expect(identityOfPage('https://example.com/blog/Tomatoes')?.key).not.toBe(identity.key);
  });

  it('is named by the key of a known site when it is a post there', () => {
    expect(identityOfPage('https://youtu.be/dQw4w9WgXcQ')?.key).toBe('yt:dQw4w9WgXcQ');
  });

  it('has none without a web address', () => {
    for (const address of ['', 'not an address', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'chrome://settings', 'mailto:ada@example.com']) expect(identityOfPage(address), address).toBe(null);
  });
});

describe('cleanUrl', () => {
  it('drops what only says where a visitor came from, and nothing else', () => {
    expect(cleanUrl('https://example.com/a?id=5&utm_source=x&utm_campaign=y&fbclid=1&gclid=2&page=2')).toBe('https://example.com/a?id=5&page=2');
    expect(cleanUrl('https://example.com/a?utm_source=x')).toBe('https://example.com/a');
    expect(cleanUrl('https://www.facebook.com/ada?__cft__[0]=AZX&__cft__%5B1%5D=B&__tn__=-UC%2CP-R')).toBe('https://www.facebook.com/ada');
    expect(cleanUrl('https://example.com/a?msclkid=1&mc_eid=2&igsh=3&mibextid=4&_hsenc=5')).toBe('https://example.com/a');
  });

  it('leaves the rest of an address as the site wrote it, so that it still opens', () => {
    for (const address of ['https://example.com/viewtopic.php?12345', 'https://example.com/a?title=T%C3%A4st%20one&x=a+b', 'https://example.com/a?list=1&list=2&empty=', 'https://example.com/%E7%95%AA%E8%8C%84', 'http://example.com:8080/a', 'https://example.com/']) {
      expect(cleanUrl(address)).toBe(address);
    }
    expect(cleanUrl('https://example.com/a?title=T%C3%A4st%20one&utm_source=x')).toBe('https://example.com/a?title=T%C3%A4st%20one');
  });

  it('does not change an address it has cleaned', () => {
    for (const { forms } of Object.values(POSTS).flat()) for (const form of forms) expect(cleanUrl(cleanUrl(form))).toBe(cleanUrl(form));
  });

  it('gives an empty text for everything that is not a web address', () => {
    for (const address of ['', 'example.com', 'javascript:alert(1)', 'blob:https://example.com/1', 'ftp://example.com/']) expect(cleanUrl(address), address).toBe('');
  });
});

describe('typedAddress', () => {
  it('takes an address with or without https://', () => {
    expect(typedAddress('example.com/blog/')).toBe('https://example.com/blog');
    expect(typedAddress('http://example.com/blog?utm_source=x')).toBe('http://example.com/blog');
    expect(typedAddress('www.example.com')).toBe('https://www.example.com/');
  });

  it('refuses what is none', () => {
    for (const text of ['', 'reddit', 'not a url', '@ada', 'https://', 'javascript:alert(1)', '/blog', 'ada@example.com']) expect(typedAddress(text), text).toBe('');
  });
});

describe('a post without an address', () => {
  it('is named by its author and the beginning of its words, not by capitals and spaces', () => {
    expect(identityOfText('  We are HIRING two bakers ', 'Ada Example')).toEqual({ key: 't:1v53k0kllrq', url: '' });
    expect(identityOfText('we are hiring two bakers', 'ada example').key).toBe('t:1v53k0kllrq');
    expect(identityOfText('we are hiring three bakers', 'Ada Example').key).not.toBe('t:1v53k0kllrq');
    // The same wish from two people.
    expect(identityOfText('We are hiring two bakers', 'Bob').key).not.toBe('t:1v53k0kllrq');
    const beginning = 'x'.repeat(399);
    expect(identityOfText(`${beginning}yes`, '').key).toBe(identityOfText(`${beginning}y, and the rest of it`, '').key);
    expect(identityOfText(`${beginning}yes`, '').key).not.toBe(identityOfText(`${beginning}no`, '').key);
  });
});

describe('two keys of one post', () => {
  it('are possible when one of them is weak, and on LinkedIn, where a post has two numbers', () => {
    for (const weak of ['t:5ixa1s2yfr', 'li:card:AbC']) {
      expect(isWeakKey(weak)).toBe(true);
      expect(isSamePost(weak, 'x:1')).toBe(true);
      expect(isSamePost('li:urn:li:activity:1', weak)).toBe(true);
    }
    expect(isSamePost('li:urn:li:activity:1', 'li:urn:li:share:2')).toBe(true);
    expect(isSamePost('li:urn:li:ugcPost:3', 'li:urn:li:activity:1')).toBe(true);
  });

  it('are not possible for two posts somebody wrote with the same words', () => {
    for (const [key, other] of [['x:1', 'x:2'], ['li:urn:li:activity:1', 'li:urn:li:activity:2'], ['li:urn:li:activity:1', 'li:job:2'], ['u:https://example.com/1', 'u:https://example.com/2'], ['x:1', 'li:urn:li:activity:1']]) {
      expect(isSamePost(key, other), `${key} ${other}`).toBe(false);
    }
    for (const strong of ['x:1', 'li:urn:li:activity:1', 'li:job:1', 'u:https://example.com/', 'fb:pfbid1', 'yt:c:1']) expect(isWeakKey(strong)).toBe(false);
  });
});

describe('contentKeyOf', () => {
  it('never changes: it is stored with every post', () => {
    expect(contentKeyOf('We are hiring two bakers', 'Ada  Example')).toBe('1v53k0kllrq');
  });

  it('is about the words and the author, not about how they are written', () => {
    expect(contentKeyOf('WE ARE  hiring two bakers', 'ada example')).toBe('1v53k0kllrq');
    expect(contentKeyOf('We are hiring two bakers', 'Bob')).not.toBe('1v53k0kllrq');
    expect(contentKeyOf('Ada', 'hiring')).not.toBe(contentKeyOf('hiring', 'Ada'));
  });
});

describe('two texts', () => {
  const whole = 'We are hiring two bakers for our new shop.';
  it.each(['We are hiring two…', 'We are hiring two …', 'we are HIRING two ba...', 'We are hiring two bakers', whole])('are one when a page shows its beginning: %s', (shown) => {
    expect([isSameText(shown, whole), isSameText(whole, shown)]).toEqual([true, true]);
  });

  it('are two when they go on differently', () => {
    expect(isSameText('We are hiring three…', whole)).toBe(false);
    expect(isSameText('We are hiring two bakers for our old shop.', whole)).toBe(false);
  });
});
