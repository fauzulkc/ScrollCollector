// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { toCsv } from '../lib/export/csv.js';
import { fileName } from '../lib/export/entry.js';
import { toHtml } from '../lib/export/html.js';
import { toJson } from '../lib/export/json.js';
import { NotRestored, readBackup } from '../lib/export/restore.js';
import { BAND, PLACE } from '../lib/matching/matching.js';
import { TOPICS } from '../lib/matching/topics.js';
import { IGNORED } from '../panel/view.js';

const AT = new Date(2026, 11, 24, 14, 32).getTime();
const DAY = 24 * 60 * 60 * 1000;
const COOKING = { id: 'cooking', name: 'Cooking', text: 'recipes people cook at home', enabled: true, collects: true, colour: 4 };
const FOOTBALL = { id: 'football', name: '', text: 'football <b>finals</b>', enabled: true, collects: false, colour: 0 };
/** Quotes, commas, line breaks, an emoji, Arabic, a formula and two attempts to run something. */
const WORDS = 'She said "soup, again",\nand left \u{1f600}.\n\n=HYPERLINK("https://evil.example","open")\nمرحبا بالعالم، هذا نص\n</script><img src=x onerror="window.hacked=1">';
/** The same, cut in the middle of another emoji. */
const DIFFICULT = `${WORDS} \ud83d…`;
const WITHOUT_HALF_EMOJI = `${WORDS} …`;

const match = (prompt, strength, band = BAND.MATCH, by = 'model') => ({ prompt, strength, band, by });
const entry = (facts = {}, { matches = [], topic = null, place = PLACE.LIST } = {}) => ({
  post: { row: 7, key: 'li:urn:li:activity:1', contentKey: 'c1', site: 'linkedin.com', url: 'https://www.linkedin.com/feed/update/urn:li:activity:1/', author: 'Ada Kim', authorUrl: 'https://www.linkedin.com/in/ada', text: 'Soup for six', at: AT, ad: false, collected: true, favourite: false, kept: false, topic: null, familiar: true, answers: {}, isRead: true, ...facts },
  matches,
  topic,
  place
});
const whole = (pieces) => [...pieces].join('');

/** The cells as a spreadsheet finds them that expects another separator: only a quote that begins a cell protects what follows it. */
function cellsBetween(file, separator) {
  const cells = [''];
  let isQuoted = false;
  for (let i = 0; i < file.length; i++) {
    const isFirst = i === 0 || (!isQuoted && [separator, '\n'].includes(file[i - 1]));
    if (file[i] === '"' && isFirst) isQuoted = true;
    else if (isQuoted && file[i] === '"' && file[i + 1] === '"') cells[cells.length - 1] += file[i++];
    else if (isQuoted && file[i] === '"') isQuoted = false;
    else if (!isQuoted && [separator, '\n'].includes(file[i])) cells.push('');
    else cells[cells.length - 1] += file[i];
  }
  return cells;
}

describe('file names', () => {
  it('say when the file was saved and how many posts are in it', () => {
    expect(fileName('json', 12, AT)).toBe('scrollcollector-2026-12-24-1432-12-posts.json');
    expect(fileName('html', 1, new Date(2026, 0, 5, 9, 7).getTime())).toBe('scrollcollector-2026-01-05-0907-1-post.html');
  });
});

describe('JSON', () => {
  it('has every fact, the prompts, and the matches by name', () => {
    const answers = { abc: { probability: 0.9, by: 'browser', at: AT } };
    const file = JSON.parse(whole(toJson([
      entry({ text: DIFFICULT, favourite: true, kept: true, topic: TOPICS[2].id, answers }, { matches: [match(COOKING, 0.918), match(FOOTBALL, 0.41, BAND.POSSIBLE, 'browser')] }),
      entry({ key: 'x:2' })
    ], { prompts: [COOKING, FOOTBALL], at: AT })));
    expect(file).toMatchObject({ format: 'scrollcollector', version: 1, exportedAt: new Date(AT).toISOString(), prompts: [COOKING, FOOTBALL] });
    const { isRead, ...facts } = entry({ text: DIFFICULT, favourite: true, kept: true, topic: TOPICS[2].id, answers }).post;
    expect(file.posts).toHaveLength(2);
    expect(file.posts[0]).toEqual({ ...facts, matches: [{ prompt: 'Cooking', strength: 92, by: 'model' }], possibleMatches: [{ prompt: 'football <b>finals</b>', strength: 41, by: 'browser' }] });
  });

  it('is read back as it was saved', () => {
    const url = 'https://www.linkedin.com/feed/update/urn:li:activity:1';
    const posts = [entry({ url, text: DIFFICULT, favourite: true }), entry({ url, key: 'x:2', at: AT - DAY, topic: TOPICS[0].id, kept: true })];
    const { posts: read, prompts, broken } = readBackup(whole(toJson(posts, { prompts: [COOKING, { ...FOOTBALL, enabled: false }], at: AT })));
    // What the model reads from a text, and the number of a post, belong to one collection only.
    expect(read).toEqual([posts[1], posts[0]].map(({ post: { row, contentKey, familiar, isRead, ...facts } }) => expect.objectContaining(facts)));
    expect(prompts).toEqual([COOKING, { ...FOOTBALL, enabled: false }]);
    expect(broken).toBe(0);
  });

  it('without any post is still a file', () => {
    expect(JSON.parse(whole(toJson([], { prompts: [], at: AT }))).posts).toEqual([]);
  });
});

/** Rows and cells as a spreadsheet reads them. @param {string} text */
function cellsOf(text) {
  const rows = [[]];
  for (const [, cell, end] of text.matchAll(/"((?:[^"]|"")*)"(,|\r\n)/g)) {
    rows.at(-1).push(cell.replaceAll('""', '"'));
    if (end === '\r\n') rows.push([]);
  }
  return rows.slice(0, -1);
}

describe('CSV', () => {
  it('has a row for every post, with the prompts by name', () => {
    const file = whole(toCsv([
      entry({ favourite: true }, { matches: [match(COOKING, 0.918), match(FOOTBALL, 0.41, BAND.POSSIBLE)], topic: TOPICS[2].id }),
      entry({ site: 'example.com', author: '', authorUrl: '', url: '', ad: true })
    ]));
    expect(file.startsWith('\ufeff"Collected at",')).toBe(true);
    expect(cellsOf(file)).toEqual([
      ['Collected at', 'Site', 'Author', 'Author address', 'Address', 'Text', 'Topic', 'Favourite', 'Promoted', 'Matches'],
      ['2026-12-24 14:32', 'LinkedIn', 'Ada Kim', 'https://www.linkedin.com/in/ada', 'https://www.linkedin.com/feed/update/urn:li:activity:1/', 'Soup for six', TOPICS[2].name, 'yes', 'no', 'Cooking 92; possible match: football <b>finals</b> 41'],
      ['2026-12-24 14:32', 'example.com', '', '', '', 'Soup for six', '', 'no', 'yes', '']
    ]);
  });

  it('keeps a difficult text in one cell, without the half emoji', () => {
    const [, [, , , , , text]] = cellsOf(whole(toCsv([entry({ text: DIFFICULT })])));
    expect(text).toBe(WITHOUT_HALF_EMOJI.replace('=HYPERLINK', "'=HYPERLINK"));
  });

  it('never gives a spreadsheet something to calculate', () => {
    const starts = ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1+1'];
    const texts = cellsOf(whole(toCsv(starts.map((text) => entry({ text }))))).slice(1).map((cells) => cells[5]);
    expect(texts).toEqual(starts.map((text) => `'${text}`));
    const [, [, , author, , , text]] = cellsOf(whole(toCsv([entry({ author: '\ud83d=cmd()', text: '2 + 2' })])));
    expect([author, text]).toEqual(["'=cmd()", '2 + 2']);
  });

  it('gives nothing to calculate to a spreadsheet either that separates cells at semicolons or at tabs', () => {
    const texts = ['Three rules;=1+1;paint', 'Rules\n=HYPERLINK("https://evil.example";"open")', 'Rules;"=1+1;', 'Rules\t@SUM(A1)', 'Rules; +cmd|x', 'Rules;＝1+1', "Rules;-SUM(A1)"];
    const file = whole(toCsv(texts.map((text) => entry({ text }))));
    for (const separator of [';', '\t']) {
      const cells = cellsBetween(file, separator);
      expect(cells.length).toBeGreaterThan(texts.length);
      expect(cells.filter((cell) => /^\s*[=+\-@＝＋－＠]/.test(cell))).toEqual([]);
    }
  });

  it('leaves the points of a list as they are', () => {
    const text = 'For six:\n- bread\n- soup; + salt\n@ada brings wine';
    expect(cellsOf(whole(toCsv([entry({ text })])))[1][5]).toBe(text);
  });

  it('breaks a line inside a cell with one character, whatever the text had', () => {
    expect(cellsOf(whole(toCsv([entry({ text: 'one\r\ntwo\rthree\nfour' })])))[1][5]).toBe('one\ntwo\nthree\nfour');
  });
});

describe('HTML', () => {
  const opened = (entries, how = {}) => new DOMParser().parseFromString(whole(toHtml(entries, { about: 'The whole collection.', byDay: true, at: AT, ...how })), 'text/html');
  const wordsOf = (element) => element.textContent.replace(/\s+/g, ' ').trim();

  it('shows the posts under their days, in the order they were given', () => {
    const page = opened([entry({ text: 'first' }), entry({ text: 'second', at: AT - 60_000 }), entry({ text: 'third', at: AT - 3 * DAY })]);
    expect(page.title).toContain('3 posts, 24 December 2026');
    expect([...page.querySelectorAll('h2, .text')].map(wordsOf)).toEqual(['Thursday 24 December 2026', 'first', 'second', 'Monday 21 December 2026', 'third'].map((words) => expect.stringMatching(words.replace(' ', ',? '))));
    expect(wordsOf(page.querySelector('header'))).toContain('Times say when a post was collected, not when it was published.');
  });

  it('that is sorted by strength has the day beside every post instead', () => {
    const page = opened([entry({ at: AT - DAY }), entry()], { byDay: false, about: 'Posts matching “<Cooking>”.' });
    expect([...page.querySelectorAll('h2')]).toEqual([]);
    expect([...page.querySelectorAll('time')].map(wordsOf)).toEqual(['23 December 2026 at 14:32', '24 December 2026 at 14:32']);
    expect(wordsOf(page.querySelector('header'))).toContain('Posts matching “<Cooking>”.');
  });

  it('keeps the words of a post words: nothing in them is an element, a script or a link', () => {
    const page = opened([entry({ text: DIFFICULT, author: '<b>Ada</b>', authorUrl: 'javascript:alert(1)', url: 'data:text/html,x', site: '"><script>x</script>.example' }, { matches: [match(FOOTBALL, 0.7)] })]);
    expect(page.querySelector('.text').textContent).toBe(WITHOUT_HALF_EMOJI);
    expect(page.querySelector('h3').textContent).toBe('<b>Ada</b>');
    expect(page.querySelector('.match').textContent).toBe('football <b>finals</b> 70');
    expect(page.querySelectorAll('img, b, a, iframe, link, script')).toHaveLength(1);
  });

  it('can load nothing, and links tell nobody where they were opened', () => {
    const page = opened([entry()]);
    expect(page.querySelector('meta[http-equiv]').getAttribute('content')).toMatch(/^default-src 'none'; style-src 'nonce-([\w-]+)'; script-src 'nonce-\1'; base-uri 'none'; form-action 'none'$/);
    expect([...page.querySelectorAll('a')].map((link) => [link.href, link.rel])).toEqual([['https://www.linkedin.com/in/ada', 'noreferrer'], ['https://www.linkedin.com/feed/update/urn:li:activity:1/', 'noreferrer']]);
    expect(page.querySelectorAll('[src], link, iframe')).toHaveLength(0);
  });

  it('offers to open a post only when its address is known', () => {
    const offers = (/** @type {object} */ facts) => opened([entry(facts)]).querySelector('article').textContent.includes('Open the post');
    expect([offers({}), offers({ url: '' })]).toEqual([true, false]);
  });

  it('lets every post choose its direction and keeps its line breaks', () => {
    const page = opened([entry({ text: 'مرحبا\nHello' })]);
    expect(page.querySelector('.text').getAttribute('dir')).toBe('auto');
    expect(page.querySelector('.text').textContent).toBe('مرحبا\nHello');
    expect(page.querySelector('style').textContent).toMatch(/\.text \{[^}]*white-space: pre-wrap/);
  });

  it('says about each post what the person sees in the panel, and nothing about how it was found out', () => {
    const marksOf = (...given) => wordsOf(opened([entry(...given)]).querySelector('article ul'));
    expect(marksOf({ favourite: true, kept: true, ad: true }, { matches: [match(COOKING, 0.92, BAND.MATCH, 'openai'), match(FOOTBALL, 0.41, BAND.POSSIBLE)], topic: TOPICS[2].id }))
      .toBe(`Cooking 92Possible match: football <b>finals</b> 41Topic: ${TOPICS[2].name}FavouriteKeptPromoted`);
    expect(marksOf({}, { place: PLACE.EARLIER })).toBe('Matches no prompt any more');
    expect(marksOf({}, { place: PLACE.EARLIER, matches: [match(FOOTBALL, 0.7)] })).toBe('football <b>finals</b> 70');
    expect(marksOf({}, { place: IGNORED })).toBe('Hidden by an ignore list');
    expect(marksOf()).toBe('');
  });

  it('offers the prompts that match something, with how many posts each has', () => {
    const page = opened([entry({}, { matches: [match(FOOTBALL, 0.7)] }), entry({}, { matches: [match(COOKING, 0.9), match(FOOTBALL, 0.6)] }), entry({}, { matches: [match(COOKING, 0.4, BAND.POSSIBLE)] })]);
    expect([...page.querySelectorAll('option')].map(wordsOf)).toEqual(['All posts', 'football <b>finals</b> (2)', 'Cooking (1)']);
    expect(opened([entry()]).querySelector('select').closest('label').hidden).toBe(true);
  });

  it('says where a long post was cut', () => {
    const noteOf = (text) => opened([entry({ text })]).querySelector('.text + .quiet')?.textContent;
    expect(noteOf(`${'word '.repeat(790)}…`)).toMatch(/only the beginning/);
    expect(noteOf('word '.repeat(790))).toBe(undefined);
    expect(noteOf('Wait for it…')).toBe(undefined);
  });
});

describe('a file to restore from', () => {
  const reading = (file) => () => readBackup(typeof file === 'string' ? file : JSON.stringify(file));
  const [{ post }] = [entry()];

  it('that cannot be used says why, and that nothing was changed', () => {
    for (const file of ['', '{"format":"scrollcollector","version":1,"posts":[{"key":', '[]', 'null', '{"items":[]}', { format: 'scrollcollector', version: 1 }, { format: 'other', version: 1, posts: [post] }]) {
      expect(reading(file)).toThrow(NotRestored);
      expect(reading(file)).toThrow(/damaged, or it is not a JSON file from ScrollCollector\. Nothing was changed\./);
    }
    expect(reading({ format: 'scrollcollector', version: 2, posts: [post] })).toThrow(/newer version of ScrollCollector\. Nothing was changed\. Update/);
    expect(reading({ format: 'scrollcollector', version: 1, posts: [] })).toThrow(/no posts in this file\. Nothing was changed\./);
  });

  it('gives what is a post and counts what is none', () => {
    const { posts, prompts, broken } = readBackup(JSON.stringify({ format: 'scrollcollector', version: 1, prompts: 'none', posts: [post, null, 5, { ...post, key: '' }, { ...post, key: 'x'.repeat(5000) }, { ...post, text: '  ' }, { ...post, site: undefined }, { ...post, site: 'not a site' }] }));
    expect(posts.map(({ key }) => key)).toEqual([post.key]);
    expect(prompts).toEqual([]);
    expect(broken).toBe(7);
  });

  it('gives the posts oldest first, also when their dates are written differently', () => {
    const { posts } = readBackup(JSON.stringify({ format: 'scrollcollector', version: 1, prompts: [], posts: [{ ...post, key: 'x:3', at: AT }, { ...post, key: 'x:2', at: `${AT - DAY}` }, { ...post, key: 'x:1', at: new Date(AT - 2 * DAY).toISOString() }] }));
    expect(posts.map(({ key, at }) => [key, at])).toEqual([['x:1', AT - 2 * DAY], ['x:2', AT - DAY], ['x:3', AT]]);
  });

  it('of version 0.11 gives the posts with their authors, marks and chosen topics', () => {
    const item = (facts) => ({ id: 'a1', postKey: 'x:12', timestamp: AT, sourcePlatform: 'x.com', sourceUrl: 'https://x.com/anna/status/12', authorName: 'Anna Smith', authorUrl: 'https://x.com/anna', canonicalAuthorName: 'Joanna Smith', textSnippet: 'Tweet by: Anna Smith\n\nRain again,\nand no bus.', assignedTag: TOPICS[4].name, tags: [], isFavorite: false, isAd: false, matchInfo: { engine: 'lexical' }, ...facts });
    const { posts, prompts, broken, isOld } = readBackup(JSON.stringify({
      schema: 'scrollcollector.export/v2', exportedAt: new Date(AT).toISOString(), version: '0.11.0', prompt: 'weather in the city', promptFilterEnabled: false,
      items: [item(), item({ id: 'a2', postKey: 'x:11', timestamp: AT - DAY, sourceUrl: 'https://x.com/anna/status/11', textSnippet: 'Tweet by: Anna Smith\n\nSnow.', isFavorite: true, matchInfo: { engine: 'lexical', manual: true } }), item({ id: 'a3', textSnippet: '' })]
    }));
    expect(posts).toEqual([
      expect.objectContaining({ key: 'x:11', text: 'Snow.', favourite: true, kept: true, topic: TOPICS[4].id, at: AT - DAY }),
      expect.objectContaining({ key: 'x:12', site: 'x.com', url: 'https://x.com/anna/status/12', author: 'Anna Smith', authorUrl: 'https://x.com/anna', text: 'Rain again,\nand no bus.', favourite: false, kept: false, topic: null, at: AT })
    ]);
    expect(prompts).toEqual([expect.objectContaining({ text: 'weather in the city', enabled: false, collects: true })]);
    expect([broken, isOld]).toEqual([1, true]);
  });
});
