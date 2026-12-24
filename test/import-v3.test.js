import 'fake-indexeddb/auto';
import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE, openDatabase, readAllPosts, readNote, readPreview } from '../lib/collection/database.js';
import { leftOutFromV3, postsFromV3, settingsFromV3, withoutDoubles } from '../lib/collection/import-v3.js';
import { eraseOlderData, importOlderData } from '../lib/collection/older-data.js';
import { MESSAGE, UNDO_SECONDS } from '../lib/messages.js';
import { applyChange } from '../lib/settings/changes.js';
import { choicesIn, defaultSettings, MAXIMUM_IGNORED, MAXIMUM_PROMPT_LENGTH, MAXIMUM_PROMPTS } from '../lib/settings/settings.js';
import { createApp } from '../worker/app.js';
import { byHand, configurationV3, itemV2, itemV3, siteV3, storedV3, tagV3 } from './fixtures/stored-v3.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

/** In September 2026: long before any day these tests run on. */
const NOW = 1790000000000;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => vi.restoreAllMocks());

describe('settings', () => {
  const from = (changes) => settingsFromV3(configurationV3(changes));
  const withTags = (...tags) => ({ trackedTags: [...configurationV3().trackedTags, ...tags] });
  const withTopic = (name, changes) => ({ trackedTags: configurationV3().trackedTags.map((tag) => (tag.label === name ? { ...tag, ...changes } : tag)) });
  const without = (name) => ({ trackedTags: configurationV3().trackedTags.filter(({ label }) => label !== name) });

  it('are the new defaults when nothing was changed, and reading goes on', () => {
    expect(from()).toEqual({ ...defaultSettings(), hasStarted: true, hasNews: true });
  });

  it('keep the prompt, switched on or off', () => {
    expect(from({ matchPrompt: 'boats for sale', isMatchPromptEnabled: true }).prompts).toEqual([{ id: 'main', name: '', text: 'boats for sale', enabled: true, collects: true, colour: 0 }]);
    expect(from({ matchPrompt: 'boats for sale', isMatchPromptEnabled: false }).prompts).toEqual([{ id: 'main', name: '', text: 'boats for sale', enabled: false, collects: true, colour: 0 }]);
    expect(from({ matchPrompt: '', isMatchPromptEnabled: true }).prompts).toEqual([]);
  });

  it("keep the person's own prompts in their order, with both switches", () => {
    const tags = [
      tagV3('Sailing', { id: 't_1', prompt: 'sailing boats and their repair' }),
      tagV3('Bread', { id: 't_2', prompt: '', collects: false }),
      tagV3('Trams', { id: 't_3', isEnabled: false })
    ];
    expect(from({ matchPrompt: 'harbours', isMatchPromptEnabled: true, ...withTags(...tags) }).prompts).toEqual([
      { id: 'main', name: '', text: 'harbours', enabled: true, collects: true, colour: 0 },
      { id: 't_1', name: 'Sailing', text: 'sailing boats and their repair', enabled: true, collects: true, colour: 1 },
      { id: 't_2', name: 'Bread', text: 'Bread', enabled: true, collects: false, colour: 2 },
      { id: 't_3', name: 'Trams', text: 'Trams', enabled: false, collects: true, colour: 3 }
    ]);
  });

  it('have only the words of the person in a prompt: the old version wrote some around a name, and took them off before it read them', () => {
    const texts = (...prompts) => from({ matchPrompt: 'Find posts related to boats.', isMatchPromptEnabled: true, ...withTags(...prompts.map((prompt, i) => tagV3(`Name ${i}`, { id: `t_${i}`, prompt }))) }).prompts.map(({ text }) => text);
    expect(texts('Find posts related to Name before it was changed.', ' find posts related to ferries', 5, null)).toEqual(['Find posts related to boats.', 'Name before it was changed', 'find posts related to ferries', 'Name 2', 'Name 3']);
  });

  it('cut a prompt that is too long after a whole word, and show it', () => {
    const [{ text }] = from({ matchPrompt: Array.from({ length: 300 }, (_, i) => `harbour${i}`).join(' '), isMatchPromptEnabled: true }).prompts;
    expect(text.length).toBeLessThanOrEqual(MAXIMUM_PROMPT_LENGTH);
    expect(text).toMatch(/ harbour\d{2}…$/);
  });

  it('let a tag from before 0.11 only sort, as it did, and forget the topics the old version had invented', () => {
    const { isLens, collects, ...older } = tagV3('Sailing', { id: 't1782000000000' });
    const invented = { id: 'dt_1782000000001_ab1c', label: 'Lighthouses', isEnabled: true, isDynamic: true, isSticky: false };
    expect(from(withTags(older, invented)).prompts).toEqual([{ id: 't1782000000000', name: 'Sailing', text: 'Sailing', enabled: true, collects: false, colour: 0 }]);
  });

  it('switch a prompt off whose name was ignored: its posts were hidden and not collected', () => {
    const { prompts, ignored } = from({ ignoredTags: ['crypto', 'Health', 7, null], ...withTopic('Health', { prompt: 'sleep' }) });
    expect([prompts, ignored.topics]).toEqual([[{ id: 't1', name: 'Health', text: 'sleep', enabled: false, collects: false, colour: 0 }], ['t1']]);
    expect(from({ ignoredTags: ['crypto'], ...withTags(tagV3('Crypto'), tagV3('Trams')) }).prompts.map(({ name, enabled }) => [name, enabled])).toEqual([['Crypto', false], ['Trams', true]]);
  });

  it('hide the topics that were switched off or taken out', () => {
    expect(from(withTopic('Sports', { isEnabled: false })).hiddenTopics).toEqual(['t17']);
    expect(from(without('Weather')).hiddenTopics).toEqual(['t5']);
    // Taken out to make room for a prompt with the same name.
    const { hiddenTopics, prompts } = from({ trackedTags: [...without('Weather').trackedTags, tagV3('Weather', { id: 't_1', prompt: 'storm warnings' })] });
    expect(hiddenTopics).toEqual(['t5']);
    expect(prompts).toMatchObject([{ id: 't_1', name: 'Weather', text: 'storm warnings', collects: true }]);
  });

  it('make a prompt that only sorts out of a topic the person described in other words', () => {
    const { prompts, hiddenTopics } = from(withTopic('Health', { prompt: 'sleep, and food for runners' }));
    expect(prompts).toEqual([{ id: 't1', name: 'Health', text: 'sleep, and food for runners', enabled: true, collects: false, colour: 0 }]);
    expect(hiddenTopics).toEqual([]);
    expect(from(withTopic('Health', { prompt: '' })).prompts).toEqual([]);
    // The person's own prompts come first.
    expect(from({ trackedTags: [...withTopic('Health', { prompt: 'sleep' }).trackedTags, tagV3('Sailing')] }).prompts.map(({ name }) => name)).toEqual(['Sailing', 'Health']);
  });

  it('keep all topics of somebody who began with the first versions, which had other ones', () => {
    const first = ['Tech', 'Finance', 'AI & Machine Learning'].map((label, i) => ({ id: `t${i + 1}`, label, isEnabled: true, isLens: true, collects: false }));
    const { hiddenTopics, prompts } = from({ trackedTags: [...first, { id: 't_ads', label: 'Ads', isEnabled: true, isPseudo: true }] });
    expect(hiddenTopics).toEqual([]);
    expect(prompts.map(({ name, text, collects }) => [name, text, collects])[0]).toEqual(['Tech', 'Tech', false]);
    expect(prompts).toHaveLength(3);
  });

  it.each([['strict', 'fewer'], ['balanced', 'balanced'], ['lenient', 'more'], [undefined, 'balanced']])('call %s now %s', (strictness, now) => {
    expect(from({ intelligence: { gate: { strictness } } }).strictness).toBe(now);
  });

  it('keep every site with its switch, once', () => {
    const { sites } = configurationV3();
    const { sites: now, everySite } = from({
      sites: [...sites.map((site) => (site.domain === 'x.com' ? { ...site, isEnabled: false } : site)), siteV3('https://www.harbour-news.example/latest'), siteV3('harbour-news.example', { isEnabled: false }), siteV3('twitter.com'), siteV3('not a site')]
    });
    expect(now).toEqual([
      ...defaultSettings().sites.map((site) => (site.host === 'x.com' ? { host: 'x.com', enabled: false } : site)),
      { host: 'harbour-news.example', enabled: true }
    ]);
    expect(everySite).toBe(false);
    expect(from({ sites: sites.map((site) => (site.domain === '*' ? { ...site, isEnabled: true } : site)) }).everySite).toBe(true);
  });

  it('keep what is ignored, and that reading is paused', () => {
    const { ignored, paused } = from({
      isTrackingPaused: true,
      ignoredKeywords: ['Raffle', 'free crypto'],
      ignoredTags: ['sports', 'Something that is no topic any more'],
      ignoredLinks: ['https://www.linkedin.com/company/tidewater-bakery/'],
      ignoredDomains: ['www.harbour-news.example']
    });
    expect(ignored).toEqual({ authors: [], words: ['Raffle', 'free crypto'], topics: ['t17'], links: ['https://www.linkedin.com/company/tidewater-bakery'], sites: ['harbour-news.example'] });
    expect(paused).toBe(true);
  });

  it('ignore a link in a way that can be stopped again, however it was typed', () => {
    const settings = from({ ignoredLinks: ['https://www.linkedin.com/company/tidewater-bakery/', 'x.com/ada?ref=home', 'no link'] });
    expect(settings.ignored.links).toEqual(['https://www.linkedin.com/company/tidewater-bakery', 'https://x.com/ada']);
    const without = settings.ignored.links.reduce((left, value) => applyChange(left, { type: 'stop-ignoring', list: 'links', value }), settings);
    expect(without.ignored.links).toEqual([]);
  });

  it('keep the newest of too many ignored words and links, which are the last ones', () => {
    const many = (name) => Array.from({ length: MAXIMUM_IGNORED + 2 }, (_, i) => name(i));
    const { words, links } = from({ ignoredKeywords: many((i) => `word ${i}`), ignoredLinks: many((i) => `https://x.com/person${i}`) }).ignored;
    expect([words.length, words[0], words.at(-1)]).toEqual([MAXIMUM_IGNORED, 'word 2', `word ${MAXIMUM_IGNORED + 1}`]);
    expect([links.length, links[0], links.at(-1)]).toEqual([MAXIMUM_IGNORED, 'https://x.com/person2', `https://x.com/person${MAXIMUM_IGNORED + 1}`]);
  });

  it('name what there was no room for, and nothing else', () => {
    const words = Array.from({ length: MAXIMUM_IGNORED + 2 }, (_, i) => `word ${i}`);
    const own = Array.from({ length: MAXIMUM_PROMPTS + 1 }, (_, i) => tagV3(`Tag ${i}`, { id: `t_${i}`, isLens: true, prompt: i ? `harbours ${i}` : 'harbours '.repeat(200) }));
    const leftOut = leftOutFromV3(configurationV3({ matchPrompt: 'boats', ...withTags(...own), ignoredKeywords: [...words, words.at(-1), ' '], ignoredLinks: ['https://www.linkedin.com/feed/', 'https://x.com/ada'] }));
    expect([leftOut.prompts, leftOut.cut].map((some) => some.map(({ name }) => name))).toEqual([['Tag 49', 'Tag 50'], ['Tag 0']]);
    expect(leftOut.ignored).toBe(2);
    for (const configuration of [undefined, configurationV3()]) expect(leftOutFromV3(configuration)).toEqual({ prompts: [], cut: [], ignored: 0 });
  });

  it('do not ignore a whole site because of one post that had the address of the feed', () => {
    expect(from({ ignoredLinks: ['https://www.linkedin.com/feed/', 'https://www.facebook.com/', 'https://www.linkedin.com/jobs/', 'linkedin.com', 'www.linkedin.com/feed/', 'https://x.com/ada'] }).ignored.links).toEqual(['https://x.com/ada']);
  });

  describe('for a second opinion', () => {
    const opinion = (intelligence) => from({ intelligence }).secondOpinion;
    const openai = { enabled: true, baseUrl: 'https://models.example/v1', model: 'small-model' };
    const jev = { enabled: true, baseUrl: 'https://jev.example/', model: 'jev-2' };

    it('ask no cloud service unless one was chosen and switched on', () => {
      expect(opinion({ providers: { openai, jev } })).toMatchObject({ browser: true, cloud: 'none' });
      expect(opinion({ escalation: { provider: 'openai' }, providers: { openai: { ...openai, enabled: false } } }).cloud).toBe('none');
      expect(opinion({ escalation: { provider: 'openai' } }).cloud).toBe('none');
    });

    it('go on with the one service that was on, at its address, with its model and limits', () => {
      expect(opinion({ escalation: { provider: 'openai', perDay: 40, sendAuthor: true }, providers: { openai, jev } })).toEqual({
        browser: true, cloud: 'openai', perDay: 40, sendAuthor: true,
        openai: { address: 'https://models.example/v1', model: 'small-model' },
        jev: { address: 'https://jev.example', model: 'jev-2' }
      });
      expect(opinion({ escalation: { provider: 'jev' }, providers: { jev: { enabled: true } } })).toMatchObject({ cloud: 'jev', jev: defaultSettings().secondOpinion.jev });
    });

    it('never move to the public service when its own address is not accepted any more', () => {
      expect(opinion({ escalation: { provider: 'openai' }, providers: { openai: { ...openai, baseUrl: 'http://models.localhost:8080/v1' } } }).cloud).toBe('none');
    });

    it('stay off when they were off', () => {
      expect(opinion({ escalation: { provider: 'none' } })).toMatchObject({ browser: false, cloud: 'none' });
      expect(opinion({ providers: { nano: { enabled: false } } }).browser).toBe(false);
    });
  });

  it('come out of damaged ones too', () => {
    const { trackedTags, sites } = configurationV3();
    const damaged = settingsFromV3({
      trackedTags: [null, 'Health', { id: 't_1' }, ...trackedTags, tagV3('Sailing', { id: 't_2' }), 7],
      sites: [null, {}, ...sites, { domain: 'harbour-news.example' }],
      ignoredKeywords: [null, 'Raffle', 4], ignoredTags: [null, 'Sports'], ignoredLinks: 'none', ignoredDomains: [undefined],
      matchPrompt: null, isMatchPromptEnabled: 'yes', isTrackingPaused: null, intelligence: { gate: null, escalation: 'nano', providers: [] }
    });
    expect(damaged).toEqual({
      ...defaultSettings(), hasStarted: true, hasNews: true,
      prompts: [{ id: 't_2', name: 'Sailing', text: 'Sailing', enabled: true, collects: true, colour: 0 }],
      sites: [...defaultSettings().sites, { host: 'harbour-news.example', enabled: true }],
      ignored: { authors: [], sites: [], topics: ['t17'], words: ['Raffle'], links: [] }
    });
    for (const configuration of [undefined, null, 'none', [], { trackedTags: {}, sites: 'all' }]) expect(settingsFromV3(configuration)).toEqual({ ...defaultSettings(), hasStarted: true, hasNews: true });
  });
});

describe('a post', () => {
  const [from, first] = [(item) => postsFromV3(item, NOW), (item) => postsFromV3(item, NOW)[0]];

  it('comes with everything a person knows it by, and nothing the old version thought about it', () => {
    const item = itemV3({ canonicalAuthorName: 'Ada Kim', assignedTag: 'Policy', tags: [{ name: 'Policy', score: 0.8 }], hiddenByPrompt: true, isAd: true, isFavorite: true, favoritedAt: NOW });
    expect(from(item)).toEqual([{
      key: item.postKey, contentKey: expect.any(String), site: 'linkedin.com', url: item.sourceUrl.replace(/\/$/, ''), author: 'Ines Calder', authorUrl: 'https://www.linkedin.com/in/ines-calder',
      text: item.textSnippet.split('\n\n')[1], at: item.timestamp, ad: true, collected: true, favourite: true, kept: false, topic: null, vector: null, familiar: false, answers: {}
    }]);
  });

  it.each([
    ['linkedin.com', 'Post by: Ines Calder (Ferry captain (retired))\n\nThe harbour opens.\n\nPost by: is how I start.', 'The harbour opens.\n\nPost by: is how I start.', 'Ines Calder'],
    ['linkedin.com', 'Post by: Tidewater Bakery\nTidewater Bakery\n1,204 followers\n\nWe bake again.', 'We bake again.', 'Tidewater Bakery'],
    ['linkedin.com', 'Post by: Ines Calder (Ferry captain)\n\nLook at this.\n\nReshared from Omar Diaz:\nThe crane is back.\n\nAt last.', 'Look at this.\n\n“The crane is back.\n\nAt last.” (Omar Diaz)', 'Ines Calder'],
    ['linkedin.com', 'Post by: Ines Calder\n\nReshared post:\nThe crane is back.', '“The crane is back.”', 'Ines Calder'],
    ['linkedin.com', 'Job posting:\nDeckhand\nTidewater Ferries\nBergen', 'Deckhand\nTidewater Ferries\nBergen', ''],
    ['x.com', 'Tweet by: Omar Diaz @omar_diaz\n\nThe crane is back.', 'The crane is back.', 'Omar Diaz'],
    ['facebook.com', 'Post by: Mei Tanaka\n\nWho has a ladder?', 'Who has a ladder?', 'Mei Tanaka'],
    ['facebook.com', 'Five knots in one minute\n\nAuthor: Mei Tanaka', 'Five knots in one minute', 'Mei Tanaka'],
    ['facebook.com', 'Five knots in one minute\nAuthor: Facebook Reel', 'Five knots in one minute', ''],
    ['youtube.com', 'How to splice a rope\nChannel: Knots Weekly\nInfo: 2K views 1 month ago', 'How to splice a rope', 'Knots Weekly'],
    ['youtube.com', 'How to splice a rope\nInfo: 2K 1mo ago', 'How to splice a rope', ''],
    ['youtube.com', 'Comment by @omar:\nThis saved my boat.\nChannel: the wet one', 'This saved my boat.\nChannel: the wet one', '@omar'],
    ['github.com', 'tidewater/tide-tables\n\nTide tables for small harbours', 'tidewater/tide-tables\n\nTide tables for small harbours', ''],
    ['harbour-news.example', 'Post by: the pier\n\nNobody took this off.', 'Post by: the pier\n\nNobody took this off.', '']
  ])('of %s loses only what was written around its words: %j', (sourcePlatform, textSnippet, text, author) => {
    expect(first(itemV3({ sourcePlatform, textSnippet, authorName: '' }))).toMatchObject({ text, author });
    // The field knows better than the text.
    expect(first(itemV3({ sourcePlatform, textSnippet, authorName: '  Lena   Ortiz\nLena Ortiz' })).author).toBe('Lena Ortiz');
  });

  it.each([
    ['its key from 0.11.0', { postKey: 'x:100', sourceUrl: 'https://x.com/omar/status/100' }, 'x:100', 'https://x.com/omar/status/100'],
    ['a key of its own site when 0.11.0 had only the address', { postKey: 'url:https://x.com/omar/status/100', sourceUrl: 'https://x.com/omar/status/100?s=20' }, 'x:100', 'https://x.com/omar/status/100'],
    ['its address when the site is not known', { postKey: 'url:https://harbour-news.example/crane?id=4', sourceUrl: 'https://harbour-news.example/crane?id=4&utm_source=feed' }, 'u:https://harbour-news.example/crane?id=4', 'https://harbour-news.example/crane?id=4'],
    ['the post its address names when there is no key', { postKey: undefined, sourceUrl: 'https://www.linkedin.com/posts/ines-calder_harbour-activity-7300000000000000001-aBcD/' }, 'li:urn:li:activity:7300000000000000001', 'https://www.linkedin.com/feed/update/urn:li:activity:7300000000000000001'],
    ['the post its address names when the key was made from the words', { postKey: 'h:x.com:9z1', sourceUrl: 'https://twitter.com/omar/status/100' }, 'x:100', 'https://x.com/omar/status/100'],
    ['its words when the address is that of a company', { postKey: undefined, sourceUrl: 'https://www.linkedin.com/company/tidewater-bakery/posts/' }, expect.stringMatching(/^t:/), 'https://www.linkedin.com/company/tidewater-bakery/posts'],
    ['its words when it has no address', { postKey: '', sourceUrl: '' }, expect.stringMatching(/^t:/), '']
  ])('is known by %s', (_, changes, key, url) => {
    expect(first(itemV3(changes))).toMatchObject({ key, url });
  });

  it('stays where the person put it by hand', () => {
    expect(first(itemV3(byHand('Weather')))).toMatchObject({ topic: 't5', kept: true });
    expect(first(itemV3({ assignedTag: 'Weather', decision: { provider: 'manual' } }))).toMatchObject({ topic: 't5', kept: true });
    // One of the person's own prompts, or "Unclassified", is no topic.
    expect(first(itemV3(byHand('Sailing')))).toMatchObject({ topic: null, kept: true });
    expect(first(itemV3({ assignedTag: 'Weather' }))).toMatchObject({ topic: null, kept: false });
  });

  it('of the first versions keeps its pin as a favourite, and "Ads" as the ad mark', () => {
    expect(first({ id: 'item_1781000000000', timestamp: 1781000000000, sourcePlatform: 'www.linkedin.com', sourceUrl: '', textSnippet: 'The harbour opens', assignedTag: 'Ads', isPinned: true }))
      .toMatchObject({ favourite: true, ad: true, at: 1781000000000, site: 'linkedin.com', author: '', url: '' });
  });

  it('is cut where the new version cuts', () => {
    const { text } = first(itemV3({ textSnippet: 'word '.repeat(2000) }));
    expect(text.length).toBeLessThanOrEqual(4001);
    expect(text.endsWith('word…')).toBe(true);
  });

  it('without words is none, and one without a time gets the present', () => {
    for (const broken of [null, undefined, 7, 'text', [], {}, itemV3({ textSnippet: undefined }), itemV3({ textSnippet: ' \n ' }), itemV3({ textSnippet: 12 })]) expect(from(broken)).toEqual([]);
    const { decision, matchInfo, tags, ...bare } = itemV3({ timestamp: null, authorName: null, authorUrl: undefined, sourceUrl: 5, sourcePlatform: null, postKey: 9 });
    expect(first(bare)).toMatchObject({ at: NOW, author: '', authorUrl: '', url: '', site: '', favourite: false, ad: false });
  });

  describe('from before 0.10, which wrote posts with one address below each other', () => {
    const bakery = 'Post by: Tidewater Bakery (1,204 followers)\n\nWe bake again from Tuesday.';

    it('becomes one post when only the number of followers had changed', () => {
      const [post, ...others] = from(itemV2({ textSnippet: `${bakery}\n\n${bakery.replace('1,204', '1,210')}` }));
      expect(others).toEqual([]);
      expect(post).toMatchObject({ text: 'We bake again from Tuesday.', author: 'Tidewater Bakery', authorUrl: 'https://www.linkedin.com/company/tidewater-bakery/posts' });
    });

    it('becomes one post with its key when it was unfolded', () => {
      const tweet = (text) => `Tweet by: Omar Diaz @omar\n\n${text}`;
      expect(from(itemV2({ sourcePlatform: 'x.com', sourceUrl: 'https://x.com/omar/status/100', authorName: 'Omar Diaz', textSnippet: `${tweet('The crane is back')}\n\n${tweet('The crane is back, and so is the noise.')}` })))
        .toMatchObject([{ key: 'x:100', text: 'The crane is back, and so is the noise.', author: 'Omar Diaz' }]);
    });

    it('becomes several favourites when it was several posts', () => {
      const posts = from(itemV2({ isFavorite: true, textSnippet: `${bakery}\n\nPost by: Tidewater Bakery (1,210 followers)\n\nThe oven is broken.` }));
      expect(posts.map(({ text, author, url, favourite }) => [text, author, url, favourite])).toEqual([
        ['We bake again from Tuesday.', 'Tidewater Bakery', 'https://www.linkedin.com/company/tidewater-bakery/posts', true],
        ['The oven is broken.', 'Tidewater Bakery', 'https://www.linkedin.com/company/tidewater-bakery/posts', true]
      ]);
      expect(new Set(posts.map(({ key }) => key)).size).toBe(2);
    });

    it('gives nobody the address, the profile or the ad mark of somebody else', () => {
      const posts = from(itemV2({ isAd: true, authorName: 'Ines Calder', textSnippet: `${bakery}\n\nPost by: Ines Calder (Ferry captain)\n\nFresh bread on board.` }));
      expect(posts.map(({ text, author, url, authorUrl, ad }) => [text, author, url, authorUrl, ad])).toEqual([
        ['We bake again from Tuesday.', 'Tidewater Bakery', '', '', false],
        ['Fresh bread on board.', 'Ines Calder', '', '', false]
      ]);
    });
  });
});

describe('a post that is in the old list twice', () => {
  /** Newest first, like the old list. */
  const once = (...items) => withoutDoubles(items.flatMap((item) => postsFromV3(item, NOW)));

  it('comes once, with everything that was marked or known on one of them', () => {
    const item = itemV3({ sourcePlatform: 'x.com', postKey: 'x:100', sourceUrl: '', authorName: '', authorUrl: '', textSnippet: 'The harbour opens', timestamp: 3000 });
    const [address, chosen] = [{ sourceUrl: 'https://x.com/ines/status/100', isAd: true }, byHand('News')];
    const oldest = { authorName: 'Ines Calder', authorUrl: 'https://x.com/ines', textSnippet: 'The harbour opens on Monday, and the pier on Friday.', isFavorite: true, thumb: { key: 'picture' }, timestamp: 1000 };
    // Its words and its author are also what it is found by when a page shows it again.
    expect(once(item, { ...item, ...address, ...chosen, timestamp: 2000 }, { ...item, ...oldest })).toEqual(once({ ...item, ...address, ...chosen, ...oldest }));
  });

  it('is recognized by its words when one of them has a weaker key, or LinkedIn gave it two numbers', () => {
    const item = itemV3();
    expect(once({ ...item, postKey: 't:1x2y3z', sourceUrl: '' }, item)).toMatchObject([{ key: item.postKey, url: item.sourceUrl.replace(/\/$/, '') }]);
    expect(once(item, { ...item, postKey: 'li:card:9f', sourceUrl: '', isFavorite: true })).toMatchObject([{ key: item.postKey, favourite: true }]);
    expect(once({ ...item, postKey: 'li:urn:li:ugcPost:7400000000000000001' }, item)).toHaveLength(1);
  });

  it('is not mistaken for another one with the same words', () => {
    const item = itemV3();
    const other = itemV3({ textSnippet: item.textSnippet });
    expect(once(item, other)).toHaveLength(2);
    // The same wish from two people, both without an address.
    expect(once(itemV3({ postKey: '', sourceUrl: '', textSnippet: 'Happy new year!' }), itemV3({ postKey: '', sourceUrl: '', textSnippet: 'Happy new year!', authorName: 'Omar Diaz' }))).toHaveLength(2);
    // Two reports of one person that only begin alike.
    const report = `${'The tide tables of this harbour, as every week. '.repeat(10)}High water on Monday`;
    expect(once(itemV3({ postKey: '', sourceUrl: '', textSnippet: `${report} at six.` }), itemV3({ postKey: '', sourceUrl: '', textSnippet: `${report} at nine.` }))).toHaveLength(2);
  });

  it('is not mixed up with the post that had got its address before 0.10', () => {
    const original = itemV3({ textSnippet: 'Post by: Ines Calder\n\nThe harbour opens on Monday.' });
    const sharing = itemV2({ sourceUrl: original.sourceUrl, postKey: `url:${original.sourceUrl}`, authorName: 'Omar Diaz', textSnippet: 'Post by: Omar Diaz (Crane operator)\n\nFinally. See you all there on Monday, I will bring the crane.' });
    const posts = once(original, sharing);
    expect(posts.map(({ key, author, text }) => [key, author, text])).toEqual([
      [expect.stringMatching(/^t:/), 'Omar Diaz', 'Finally. See you all there on Monday, I will bring the crane.'],
      [original.postKey, 'Ines Calder', 'The harbour opens on Monday.']
    ]);
  });

  it('keeps the order of the list', () => {
    const items = [3000, 2000, 2000, 1000].map((timestamp) => itemV3({ timestamp }));
    expect(once(...items).map(({ key }) => key)).toEqual(items.map(({ postKey }) => postKey).reverse());
  });
});

/** Somebody's collection and settings, with some of everything: eight posts, one of them twice, and two broken entries. */
function somebody() {
  const twice = itemV3();
  const stack = [
    itemV3({ sourcePlatform: 'harbour-news.example', sourceUrl: 'https://harbour-news.example/crane', postKey: 'url:https://harbour-news.example/crane', textSnippet: 'The crane is back', authorName: '', authorUrl: '' }),
    itemV3({ isFavorite: true, favoritedAt: NOW }),
    null,
    itemV3(byHand('Weather')),
    itemV3({ hiddenByPrompt: true }),
    twice,
    { id: 'broken' },
    itemV3({ isAd: true }),
    { ...twice, postKey: 't:1x2y', sourceUrl: '', isFavorite: true },
    itemV2({ textSnippet: 'Post by: Tidewater Bakery (1,204 followers)\n\nWe bake again.\n\nPost by: Tidewater Bakery (1,210 followers)\n\nThe oven is broken.' })
  ].map((item, i) => (item?.timestamp ? { ...item, timestamp: NOW - i * 1000 } : item));
  const configuration = configurationV3({ matchPrompt: 'harbours', isMatchPromptEnabled: true, ignoredKeywords: ['raffle'] });
  configuration.trackedTags.push(tagV3('Sailing', { id: 't_1' }));
  configuration.sites.push(siteV3('harbour-news.example'));
  return storedV3({ configuration, stack, secrets: { openai: 'not-a-real-key', jev: '' } });
}

/** What the worker does after its start, while nobody waits for it: reading posts, for example. @type {Promise<unknown>[]} */
const background = [];
async function settled() {
  while (background.length) await Promise.all(background.splice(0));
}

/** A start of the new version. */
async function start(fake, environment = {}) {
  const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, LanguageModel: undefined, pause: async () => {}, ...environment });
  app.inBackground = (work) => background.push(work);
  await app.start();
  await settled();
  return app;
}

/** What a person would check after the update. */
async function expectEverythingOnce(app, fake, stored) {
  const posts = await readAllPosts(app.database);
  const [favourite, chosen, twice] = [1, 3, 5].map((place) => stored.stack[place].postKey);
  expect(posts.map(({ text }) => text.replace(/^Note \d+/, 'A note'))).toEqual(['We bake again.', 'The oven is broken.', ...Array(5).fill('A note from the harbour: the new timetable starts on Monday.'), 'The crane is back'].map((text) => expect.stringContaining(text)));
  expect(new Set(posts.map(({ key }) => key)).size).toBe(8);
  expect(posts.filter((post) => post.favourite).map(({ key }) => key)).toEqual([twice, favourite]);
  expect(posts.filter(({ kept }) => kept)).toMatchObject([{ key: chosen, topic: 't5' }]);
  expect(app.settings.prompts.map(({ id, text, enabled }) => [id, text, enabled])).toEqual([['main', 'harbours', true], ['t_1', 'Sailing', true]]);
  expect(app.settings.sites.filter(({ host }) => host === 'harbour-news.example')).toEqual([{ host: 'harbour-news.example', enabled: true }]);
  expect(app.settings.ignored.words).toEqual(['raffle']);
  expect(app.status.current.upgrade.error).toBe('');
  // The old list is still there, also for the old version, and the keys of cloud services are where they were.
  expect(fake.local.get('stack')).toEqual(stored.stack);
  expect(fake.local.get('secrets')).toEqual(stored.secrets);
  expect([app.status.current.keys.openai.set, app.status.current.keys.jev.set]).toEqual([true, false]);
}

describe('the update', () => {
  it('brings everything over once, and keeps what the old version had stored', async () => {
    const stored = somebody();
    const fake = createFakeBrowser({ stored });
    const app = await start(fake);
    await expectEverythingOnce(app, fake, stored);
    expect(app.status.current.upgrade.state).toBe('done');
    expect(await readNote(app.database, NOTE.IMPORTED)).toEqual({ at: expect.any(Number), posts: 8 });
    const { settings, ...left } = Object.fromEntries(fake.local);
    expect(left).toEqual(stored);
    expect(settings, 'what nobody has touched follows the defaults of a later version').toEqual(choicesIn(app.settings));
  });

  it('happens once: what the person does afterwards stays', async () => {
    const fake = createFakeBrowser({ stored: somebody() });
    const app = await start(fake);
    const [first, second] = await readAllPosts(app.database);
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [first.row] });
    await send(app, { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'remove-prompt', id: 'main' } });
    await settled();
    const again = await start(fake);
    expect((await readAllPosts(again.database))[0].key).toBe(second.key);
    expect(again.settings.prompts.map(({ id }) => id)).toEqual(['t_1']);
  });

  it('knows its posts when a page shows them again', async () => {
    const numbered = itemV3({ textSnippet: 'Post by: Ines Calder (Ferry captain)\n\nThe crane is back.' });
    // 0.11.0 had not seen its address.
    const unnumbered = itemV3({ sourceUrl: '', postKey: 't:1k2j3h', textSnippet: 'Post by: Ines Calder (Ferry captain)\n\nThe ferry is late.' });
    const app = await start(createFakeBrowser({ stored: storedV3({ stack: [numbered, unnumbered] }) }));
    const shown = [[numbered.postKey, 'The crane is back.'], ['li:urn:li:activity:7400000000000000001', 'The ferry is late.']];
    const posts = shown.map(([key, text]) => ({ key, url: '', author: 'Ines Calder', authorUrl: '', text, ad: false, image: '' }));
    expect(await send(app, { type: MESSAGE.POSTS, posts }, page('https://www.linkedin.com/feed/'))).toMatchObject({ results: ['collected', 'collected'] });
    expect((await readAllPosts(app.database)).map(({ key, text }) => [key, text])).toEqual(shown.reverse());
  });

  it('has nothing to do in a new profile', async () => {
    const fake = createFakeBrowser();
    const app = await start(fake);
    expect(await readNote(app.database, NOTE.IMPORTED)).toEqual({ at: expect.any(Number), posts: 0 });
    expect(await readAllPosts(app.database)).toEqual([]);
    expect(app.settings).toEqual(defaultSettings());
    expect(app.status.current.upgrade).toEqual({ state: 'none', error: '' });
    expect([...fake.local.keys()]).toEqual([]);
  });

  it('counts the entries that are no posts, and leaves a note that the model has to read the others', async () => {
    const { browser } = createFakeBrowser({ stored: somebody() });
    const database = await openDatabase();
    expect(await importOlderData({ storage: browser.storage.local, database })).toEqual({ posts: 8, skipped: 2 });
    expect(await readNote(database, NOTE.UNREAD)).toBe(true);
  });

  it.each([['a damaged list', 'none'], ['an empty list', []], ['no list', undefined]])('brings the settings over with %s', async (_, stack) => {
    const app = await start(createFakeBrowser({ stored: { ...somebody(), stack } }));
    expect(app.settings.prompts).toHaveLength(2);
    expect(app.settings.hasStarted).toBe(true);
    expect(app.status.current.upgrade).toEqual({ state: 'none', error: '' });
  });

  it('needs no settings to bring posts over', async () => {
    const app = await start(createFakeBrowser({ stored: { stack: [itemV3()] } }));
    expect(await readAllPosts(app.database)).toHaveLength(1);
    expect(app.settings).toEqual({ ...defaultSettings(), hasStarted: true, hasNews: true });
  });

  it('finds the posts again when the database was lost, and leaves the settings as they are now', async () => {
    const stored = somebody();
    const fake = createFakeBrowser({ stored });
    await send(await start(fake), { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'remove-prompt', id: 'main' } });
    await settled();
    globalThis.indexedDB = new IDBFactory();
    const app = await start(fake);
    expect(await readAllPosts(app.database)).toHaveLength(8);
    expect(app.settings.prompts.map(({ id }) => id)).toEqual(['t_1']);
  });

  it('leads to posts that the model has read', async () => {
    const app = await start(createFakeBrowser({ stored: somebody() }));
    expect((await readAllPosts(app.database)).filter(({ vector }) => !vector)).toEqual([]);
  });
});

describe('an update that is interrupted', () => {
  /**
   * Runs the import up to one of its uses of the storage and the database. That one fails, or the browser closes right
   * before or right after it.
   * @returns {Promise<number>} how many uses there were
   */
  async function importUntil(fake, last, what) {
    const { promise: closed, resolve: close } = Promise.withResolvers();
    const never = new Promise(() => {});
    const database = await openDatabase();
    let uses = 0;
    const watch = (object, names) => names.map((name) => {
      const use = object[name];
      return vi.spyOn(object, name).mockImplementation(function (...given) {
        uses += 1;
        if (uses < last || (uses > last && what === 'it fails')) return use.apply(this, given);
        if (what === 'it fails') throw new DOMException('This is full.', 'QuotaExceededError');
        if (uses === last) {
          if (what === 'the browser closes after it') use.apply(this, given);
          if (object === IDBObjectStore.prototype) this.transaction.abort(); // unfinished: nothing of it is stored
          close();
        }
        return never;
      });
    });
    const watched = [
      ...watch(fake.browser.storage.local, ['get', 'set', 'remove']),
      ...watch(IDBDatabase.prototype, ['transaction']),
      ...watch(IDBObjectStore.prototype, ['getAll', 'clear', 'put', 'count'])
    ];
    await Promise.race([closed, importOlderData({ storage: fake.browser.storage.local, database }).catch(() => {})]);
    for (const spy of watched) spy.mockRestore();
    return uses;
  }

  it.each(['it fails', 'the browser closes before it', 'the browser closes after it'])('at any step, because %s, has everything once after the next start', async (what) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const steps = await importUntil(createFakeBrowser({ stored: somebody() }), Infinity, what);
    expect(steps).toBeGreaterThan(15);
    for (let step = 1; step <= steps; step++) {
      globalThis.indexedDB = new IDBFactory();
      const stored = somebody();
      const fake = createFakeBrowser({ stored });
      await importUntil(fake, step, what);
      const { settings, ...left } = Object.fromEntries(fake.local);
      expect(left, `what is left after step ${step}`).toEqual(stored);
      await expectEverythingOnce(await start(fake), fake, stored);
    }
  });

  it.each([
    ['the settings', (fake) => vi.spyOn(fake.browser.storage.local, 'set').mockRejectedValue(new Error('IO error: /home/ines/000006.log: FILE_ERROR_NO_SPACE'))],
    ['the posts', () => vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('This is full.', 'QuotaExceededError'); })]
  ])('says so when there is no space for %s, leaves the old data as it was, and works at the next start', async (_, fill) => {
    const stored = somebody();
    const fake = createFakeBrowser({ stored });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    fill(fake);
    const app = await start(fake);
    expect(app.status.current.upgrade).toEqual({ state: 'failed', error: 'Your posts from the last version could not be brought over: There may not be enough free space on this computer.' });
    expect(await readAllPosts(app.database)).toEqual([]);
    const { settings, ...left } = Object.fromEntries(fake.local);
    expect(left).toEqual(stored);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(stored.secrets.openai);
    vi.restoreAllMocks();
    await expectEverythingOnce(await start(fake), fake, stored);
  });

  it('notices a post that got lost on the way', async () => {
    const stored = somebody();
    const fake = createFakeBrowser({ stored });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function () { return this.count(); });
    const app = await start(fake);
    expect(app.status.current.upgrade).toEqual({ state: 'failed', error: 'Your posts from the last version could not be brought over: Only 7 of 8 posts could be stored.' });
    expect(await readAllPosts(app.database)).toEqual([]);
    await expectEverythingOnce(await start(fake), fake, stored);
  });

  it('adds to the posts the person has brought back from a file since then', async () => {
    const stored = somebody();
    const fake = createFakeBrowser({ stored });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(() => { throw new Error('No.'); });
    const failed = await start(fake);
    vi.restoreAllMocks();
    const { postKey, sourceUrl, textSnippet, timestamp } = stored.stack[4];
    const restored = { key: postKey, url: sourceUrl, author: 'Ines Calder', authorUrl: '', text: textSnippet.split('\n\n')[1], at: timestamp, site: 'linkedin.com', ad: false, favourite: false, kept: false, topic: null };
    expect(await send(failed, { type: MESSAGE.RESTORE_POSTS, posts: [restored, { ...restored, key: 'x:1', site: 'x.com', url: '', text: 'Only in the file', at: 1 }] })).toEqual({ ok: true, added: 2 });
    await settled();

    const app = await start(fake);
    expect(await readNote(app.database, NOTE.IMPORTED)).toMatchObject({ posts: 7 });
    const [only, ...others] = await readAllPosts(app.database).then((posts) => posts.toSorted((a, b) => a.at - b.at));
    expect(only.text).toBe('Only in the file');
    expect(others).toHaveLength(8);
    expect(others.filter(({ key }) => key === postKey)).toHaveLength(1);
  });
});

describe('the old list, after its posts have come over', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const card = (name, words, more) => itemV3({ sourcePlatform: 'harbour-news.example', postKey: `t:${name}`, sourceUrl: `https://harbour-news.example/2026/${name}?utm_source=home`, authorName: '', authorUrl: '', textSnippet: words, ...more });
  const oldList = (fake) => (fake.local.get('stack') ?? []).map(({ textSnippet }) => textSnippet);
  const seenOn = async (app, address, ...posts) => (await send(app, { type: MESSAGE.POSTS, posts: posts.map((post) => ({ url: '', author: '', authorUrl: '', ad: false, image: '', ...post })) }, page(address))).results;
  const texts = async (app) => (await readAllPosts(app.database)).map(({ text }) => text);

  it('loses what the person removes, once that cannot be taken back', async () => {
    const [comment, crane] = [itemV3({ textSnippet: 'My unsent comment about my illness' }), itemV3({ textSnippet: 'The crane is back' })];
    const fake = createFakeBrowser({ stored: storedV3({ stack: [comment, crane, null] }) });
    const { promise: undoIsOver, resolve: endUndo } = Promise.withResolvers();
    const app = await start(fake, { pause: async (milliseconds) => (milliseconds > UNDO_SECONDS * 1000 ? undoIsOver : undefined) });
    const { row } = (await readAllPosts(app.database)).find(({ text }) => text.startsWith('My unsent'));
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [row] });
    expect(fake.local.get('stack')).toHaveLength(3);
    endUndo(undefined);
    await settled();
    expect(fake.local.get('stack')).toEqual([crane, null]);
    expect(await texts(app)).toEqual(['The crane is back']);
  });

  it('loses it also when this version knows the post under a better name', async () => {
    const stack = [card('crane', 'The old crane is open to visitors again. 3 min read'), card('library', 'The library moves into the customs house.')];
    const fake = createFakeBrowser({ stored: { ...somebody(), stack } });
    const app = await start(fake);
    expect(await seenOn(app, 'https://harbour-news.example/', { key: 'u:https://harbour-news.example/2026/crane', url: 'https://harbour-news.example/2026/crane', author: 'Ada Kim', text: 'The old crane is open to visitors again.' })).toEqual(['collected']);
    const posts = await readAllPosts(app.database);
    expect(posts.map(({ key }) => key)).toEqual(['t:library', 'u:https://harbour-news.example/2026/crane']);
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: posts.map(({ row }) => row) });
    await settled();
    expect(oldList(fake)).toEqual([]);
    // And the page that shows them still, as this version reads it, brings neither back.
    expect(await seenOn(app, 'https://harbour-news.example/', ...['crane', 'library'].map((name) => ({ key: `u:https://harbour-news.example/2026/${name}`, url: `https://harbour-news.example/2026/${name}`, author: 'Ada Kim', text: `The harbours: ${name}` })))).toEqual(['ignored', 'ignored']);
  });

  it('gives what the old version has collected since, because the person went back to it', async () => {
    const fake = createFakeBrowser({ stored: storedV3({ stack: [itemV3({ textSnippet: 'The first', timestamp: NOW }), itemV3({ textSnippet: 'The second', timestamp: NOW - DAY })] }) });
    const app = await start(fake);
    const [second] = await readAllPosts(app.database);
    await send(app, { type: MESSAGE.REMOVE_POSTS, rows: [second.row] });
    await settled();
    fake.local.set('stack', [itemV3({ textSnippet: 'The fourth', timestamp: Date.now() + 2000 }), itemV3({ textSnippet: 'The third', timestamp: Date.now() + 1000, isFavorite: true }), ...fake.local.get('stack')]);

    const again = await start(fake);
    await tidyAsHoursLater(again);
    expect(await texts(again)).toEqual(['The first', 'The third', 'The fourth']);
    expect((await readAllPosts(again.database)).map(({ favourite, vector }) => [favourite, vector !== null])).toEqual([[false, true], [true, true], [false, true]]);
    expect(oldList(fake)).toHaveLength(3);
  });

  it.each([[29, true], [31, false]])('after %s days is there: %s', async (days, isThere) => {
    const fake = createFakeBrowser({ stored: somebody() });
    const app = await start(fake);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + days * DAY);
    await tidyAsHoursLater(app);
    expect(fake.local.has('stack')).toBe(isThere);
    expect(fake.local.has('configuration')).toBe(isThere);
    expect(await readAllPosts(app.database)).toHaveLength(8);
    expect(app.settings.prompts).toHaveLength(2);
  });

  /** What a start does when the last tidying was half a day ago. */
  async function tidyAsHoursLater(app) {
    await app.collection.setNote(NOTE.TIDIED, 1);
    await app.tidy.whenDue();
    await settled();
  }
});

describe('small pictures of the trial build', () => {
  const bytes = Uint8Array.from([82, 73, 70, 70]);
  async function addPictures(...names) {
    const opening = indexedDB.open('sc-thumbs', 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('thumbs');
      opening.result.createObjectStore('measure', { autoIncrement: true });
    };
    const database = await new Promise((resolve) => { opening.onsuccess = () => resolve(opening.result); });
    const transaction = database.transaction('thumbs', 'readwrite');
    for (const name of names) transaction.objectStore('thumbs').put({ buf: bytes.buffer.slice(0), type: 'image/webp' }, name);
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    database.close();
  }
  const withPicture = (key) => itemV3({ thumb: { key, w: 320, h: 180, bytes: 4, mime: 'image/webp' }, thumbAttempted: true });

  it('come with their posts', async () => {
    await addPictures('a', 'c');
    const app = await start(createFakeBrowser({ stored: storedV3({ stack: [withPicture('a'), itemV3(), withPicture('gone')] }) }));
    const [gone, none, first] = await readAllPosts(app.database);
    const preview = await readPreview(app.database, first.row);
    expect([preview.type, new Uint8Array(await preview.arrayBuffer())]).toEqual(['image/webp', bytes]);
    expect(await readPreview(app.database, none.row)).toBeUndefined();
    expect(await readPreview(app.database, gone.row)).toBeUndefined();
    expect(first).not.toHaveProperty('picture');
  });

  it('stay behind when they cannot be read, and the posts come without them', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = await start(createFakeBrowser({ stored: storedV3({ stack: [withPicture('a')] }) }));
    expect(await readAllPosts(app.database)).toHaveLength(1);
    expect(app.status.current.upgrade.state).toBe('done');
    expect(warned).toHaveBeenCalledOnce();
  });

  it('are deleted with everything else older versions left, but the settings and keys stay', async () => {
    await addPictures('a');
    await new Promise((resolve) => { indexedDB.open('sc-embeddings').onsuccess = ({ target }) => resolve(target.result.close()); });
    const fake = createFakeBrowser({ stored: { ...somebody(), escalationBudget: { date: '2026-12-24', count: 3 }, inFlightCount: 0 } });
    const app = await start(fake);
    const settings = fake.local.get('settings');
    await eraseOlderData({ storage: fake.browser.storage.local });
    expect(Object.fromEntries(fake.local)).toEqual({ settings, secrets: { openai: 'not-a-real-key', jev: '' } });
    expect((await indexedDB.databases()).map(({ name }) => name)).toEqual(['scrollcollector']);
    expect(await readAllPosts(app.database)).toHaveLength(8);
  });

  it('are deleted, but not the only settings there are when an update has failed', async () => {
    const fake = createFakeBrowser({ stored: somebody() });
    await eraseOlderData({ storage: fake.browser.storage.local });
    const app = await start(fake);
    expect(await readAllPosts(app.database)).toEqual([]);
    expect(app.settings.prompts).toHaveLength(2);
  });
});

it('brings 2,000 posts over in a few seconds', async () => {
  const stack = Array.from({ length: 2000 }, (_, i) => itemV3({ timestamp: NOW - i * 60_000 }));
  const { browser } = createFakeBrowser({ stored: storedV3({ stack }) });
  const database = await openDatabase();
  const from = performance.now();
  expect(await importOlderData({ storage: browser.storage.local, database })).toEqual({ posts: 2000, skipped: 0 });
  const milliseconds = performance.now() - from;
  console.log(`2,000 posts in ${Math.round(milliseconds)} ms, with a database in memory`);
  expect(milliseconds).toBeLessThan(5000);
});
