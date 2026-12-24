import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from '../lib/engine/engine.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { fingerprint } from '../lib/matching/matching.js';
import { defaultSettings } from '../lib/settings/settings.js';
import { arrange, authorToChoose, matchesOf, NO_CHOICES, study } from '../panel/view.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const openFile = async (path) => new Response(await readFile(path));
let engine;
beforeAll(async () => {
  engine = await createFakeEngine().load();
});

/** @param {object[]} posts newest last, unless they say when; with a vector of their own when the stand-in for the model cannot give it @param {object[]} [prompts] @param {object} [more] */
async function look(posts, prompts = [], { ignored = {}, choices = {}, ...more } = {}) {
  const table = await VectorTable.create(openFile);
  const settings = { ...defaultSettings(), ...more };
  Object.assign(settings.ignored, ignored);
  const stored = posts.map((post, i) => {
    const { vector, familiar } = { ...engine.readPost(post.text), ...post };
    table.set(i, post.isRead === false ? new Int8Array(vector.length) : vector);
    return { row: i + 1, at: 1000 + i, site: 'x.com', url: '', author: '', authorUrl: '', ad: false, collected: true, favourite: false, kept: false, topic: null, isRead: true, familiar, answers: {}, ...post };
  });
  const read = prompts.map((prompt) => ({ id: prompt.text, name: '', enabled: true, collects: true, fingerprint: fingerprint(prompt.text), ...engine.readPrompt(prompt.text), ...prompt }));
  const facts = { posts: stored, table, prompts: read, knowsPrompts: true, settings, rules: compileIgnoreRules(settings.ignored) };
  const studied = study(facts);
  return { facts, studied, view: (/** @type {object} */ now = {}) => arrange(studied, { ...NO_CHOICES, ...choices, ...now }), rows: (positions) => positions.map((i) => stored[i].row) };
}

describe('without a prompt', () => {
  it('lists everything collected, newest first', async () => {
    const { view, rows } = await look([{ text: 'one', at: 5 }, { text: 'two', at: 8 }, { text: 'three', at: 7 }, { text: 'four', at: 9, collected: false }, { text: 'five', at: 8 }]);
    expect(rows(view().list)).toEqual([5, 2, 3, 1]);
    expect(view()).toMatchObject({ all: 4, possible: [], earlier: [] });
  });

  it('puts a post where it belongs when it has taken the place of another one of the same moment', async () => {
    const { facts, studied } = await look([{ text: 'one', at: 5 }, { text: 'two', at: 5 }, { text: 'three', at: 5 }]);
    expect(studied.newestFirst).toEqual([2, 1, 0]);
    const posts = [{ ...facts.posts[0], row: 4 }, ...facts.posts.slice(1)];
    expect(study({ ...facts, posts }, { study: studied, changed: new Set([0]) }).newestFirst).toEqual([0, 2, 1]);
  });
});

describe('with prompts', () => {
  const posts = [{ text: 'robots' }, { text: 'nearly robots', collected: false }, { text: 'gardens' }, { text: 'robots and gardens' }, { text: 'gardens again', favourite: true }];
  /** A second opinion that leaves it open whether a post is about robots. @param {number} probability */
  const unsure = (probability) => ({ [fingerprint('robots')]: { probability, by: 'browser', at: 1 } });

  it('separates matches, possible matches and posts collected earlier', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }]);
    expect(rows(view().list)).toEqual([5, 4, 1]);
    expect(rows(view().possible)).toEqual([2]);
    expect(rows(view().earlier)).toEqual([3]);
    expect(view({ words: 'trains' })).toMatchObject({ list: [], possible: [], earlier: [] });
  });

  it('lists the strongest match of a chosen prompt first, or the newest', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }, { text: 'gardens' }]);
    expect(rows(view({ prompt: 'robots' }).list)).toEqual([1, 4]);
    expect(rows(view({ prompt: 'robots', order: 'newest' }).list)).toEqual([4, 1]);
    expect(['robots', 'gardens'].map((prompt) => rows(view({ prompt }).possible))).toEqual([[2], []]);
    expect(view({ prompt: 'robots' }).earlier).toEqual([]);
  });

  it('lists the possible matches of a chosen prompt in the same order', async () => {
    const { view, rows } = await look([{ text: 'one', answers: unsure(0.6) }, { text: 'two', answers: unsure(0.4) }], [{ text: 'robots' }]);
    expect([rows(view().possible), rows(view({ prompt: 'robots' }).possible), rows(view({ prompt: 'robots', order: 'newest' }).possible)]).toEqual([[2, 1], [1, 2], [2, 1]]);
  });

  it('shows what a prompt that only sorts matches, although it does not collect', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }, { text: 'gardens', collects: false }]);
    expect(rows(view().earlier)).toEqual([3]);
    expect(rows(view({ prompt: 'gardens' }).list)).toEqual([5, 3, 4]);
    expect(view().prompts.get('gardens')).toBe(3);
  });

  it('shows a new match at once, and a possible one under no prompt it only happens to match', async () => {
    const { view, rows } = await look([{ text: 'robots', collected: false }, { text: 'gardens', collected: false, answers: unsure(0.5) }], [{ text: 'robots' }, { text: 'gardens', collects: false }]);
    expect([rows(view().list), rows(view().possible)]).toEqual([[1], [2]]);
    expect([rows(view({ prompt: 'robots' }).list), rows(view({ prompt: 'gardens' }).list)]).toEqual([[1], []]);
    expect([...view().prompts.values()]).toEqual([1, 0]);
  });

  it('hides nothing while a post or a prompt has not been read by the model', async () => {
    const { view, rows } = await look([{ text: 'gardens', isRead: false }, { text: 'gardens', isRead: false, collected: false }], [{ text: 'robots' }]);
    expect(rows(view().list)).toEqual([1]);
  });

  it('knows where a post belongs as soon as one more prompt has been read', async () => {
    const { facts } = await look(posts, [{ text: 'robots' }, { text: 'gardens' }]);
    const half = study({ ...facts, prompts: facts.prompts.slice(0, 1), knowsPrompts: false });
    const whole = study(facts, { study: half, changed: new Set() });
    expect(whole.places).toEqual(study(facts).places);
    expect(whole.places).not.toEqual(half.places);
  });

  it('names the prompts of a post in the order of the person, with who decided', async () => {
    const answers = { [fingerprint('gardens')]: { probability: 0.9, by: 'browser', at: 1 } };
    const { studied } = await look([{ text: 'robots', answers }], [{ text: 'gardens' }, { text: 'music' }, { text: 'robots' }]);
    expect(matchesOf(studied, 0).map(({ prompt, by }) => [prompt.text, by])).toEqual([['gardens', 'browser'], ['robots', 'model']]);
  });
});

describe('filters', () => {
  const posts = [
    { text: 'robots in Paris', site: 'x.com', author: 'Ada Kim', authorUrl: 'https://x.com/ada', topic: 't1' },
    { text: 'robots in Rome', site: 'linkedin.com', author: 'Ada Kim', authorUrl: 'https://www.linkedin.com/in/ada', topic: 't1', favourite: true },
    { text: 'gardens in Rome', site: 'x.com', author: 'Joada Kim', authorUrl: 'https://x.com/joada', topic: 't2' },
    { text: 'gardens', site: 'x.com', author: 'Ada Kim', topic: 't2' }
  ];

  it('finds all words in any order in text, author and site, and keeps the other filters', async () => {
    const { view, rows } = await look(posts);
    expect(rows(view({ words: '  rome   ROBOTS ' }).list)).toEqual([2]);
    expect(rows(view({ words: 'kim linkedin' }).list)).toEqual([2]);
    expect(rows(view({ words: 'rome', site: 'x.com' }).list)).toEqual([3]);
  });

  it('finds a site by the name on its cards and by its address', async () => {
    const { view, rows } = await look([...posts, { text: 'a new compiler', site: 'news.ycombinator.com' }]);
    expect(['Hacker News', 'compiler hacker', 'ycombinator', 'news.ycombinator.com'].map((words) => rows(view({ words }).list))).toEqual([[5], [5], [5], [5]]);
    expect(['LinkedIn', 'linkedin.com'].map((words) => rows(view({ words }).list))).toEqual([[2], [2]]);
  });

  it('finds words however a post or a keyboard writes them', async () => {
    const { view, rows } = await look([{ text: 'I don’t mind' }, { text: 'co\u00ADope\u00ADrate' }, { text: '𝗛𝗶𝗿𝗶𝗻𝗴 bakers ❤️' }, { text: 'বাগান 🍅', author: 'José' }]);
    const found = (/** @type {string} */ words) => rows(view({ words }).list);
    expect([found("don't"), found('don’t')]).toEqual([[1], [1]]);
    expect(found('cooperate')).toEqual([2]);
    expect([found('hiring'), found('❤'), found('❤️')]).toEqual([[3], [3], [3]]);
    expect([found('বাগান'), found('JOSÉ'), found('🍅')]).toEqual([[4], [4], [4]]);
    expect(found('nothing like it')).toEqual([]);
  });

  it('finds the same while somebody types, goes back and starts again as when they search at once', async () => {
    const texts = ['a garden gate', 'the gardener waits', 'gates and wagons', 'war and garlic', 'a garnet ring', 'nothing'].map((text) => ({ text }));
    const { view, rows } = await look(texts);
    const typed = ['g', 'ga', 'gar', 'gard', 'garde', 'gard', 'gar', 'gar w', 'gar wa', 'gar wai', 'gar wa', 'r wa', 'wa', 'wag', 'wa', 'w', '', 'nothing', 'ate', 'gate', 'gate a', 'arden', 'garden'];
    const found = typed.map((words) => rows(view({ words }).list));
    for (const [i, words] of typed.entries()) {
      const { view: viewOnce, rows: rowsOnce } = await look(texts);
      expect(found[i], words).toEqual(rowsOnce(viewOnce({ words }).list));
    }
    expect([found[typed.indexOf('garde')], found[typed.indexOf('gar wa')], found.at(-1)]).toEqual([[2, 1], [4, 2], [2, 1]]);
  });

  it('gives every option the length of the list it opens', async () => {
    // Two people with one name, and posts that can be by either.
    const { studied, view } = await look([...posts, { text: 'gardens and music', site: 'x.com', author: 'Ada Kim', authorUrl: 'https://x.com/other-ada', topic: 't2' }], [{ text: 'robots' }, { text: 'gardens' }]);
    expect(view().sites).toEqual([{ value: 'x.com', count: 4 }, { value: 'linkedin.com', count: 1 }]);
    const chosenBy = { author: (key) => authorToChoose(studied, key) };
    const filters = [{ site: 'x.com' }, { topic: 't2' }, { author: chosenBy.author('https://x.com/ada') }, { author: chosenBy.author('x.com ada kim') }, { words: 'rome' }, { favourites: true }, { prompt: 'robots' }];
    for (const start of [{}, ...filters.flatMap((one, i) => filters.slice(i).map((other) => ({ ...one, ...other })))]) {
      const now = view(start);
      for (const [filter, options] of [['topic', now.topics], ['site', now.sites], ['author', now.authors]]) {
        for (const { value, count } of options) expect(view({ ...start, [filter]: chosenBy[filter]?.(value) ?? value }).list, `${JSON.stringify(start)} ${filter}=${value}`).toHaveLength(count);
      }
      for (const [prompt, count] of now.prompts) expect(view({ ...start, prompt }).list).toHaveLength(count);
      expect(view({ ...start, prompt: null }).list).toHaveLength(now.all);
      expect(view({ ...start, favourites: true }).list).toHaveLength(now.favourites);
    }
  });

  it('use the topic the person chose, else the one the model finds, and know posts without one', async () => {
    const text = 'We are hiring two bakers for our new shop near the station. Early shifts, paid training, start in March.';
    const { vector } = (await loadEngine(openFile)).readPost(text);
    const { view, rows } = await look([{ text, vector, topic: 't4' }, { text, vector }, { text, vector, isRead: false }]);
    expect(view().topics).toEqual([{ value: 'none', count: 1 }, { value: 't2', count: 1 }, { value: 't4', count: 1 }]);
    expect(['t4', 't2', 'none'].map((topic) => rows(view({ topic }).list))).toEqual([[1], [2], [3]]);
  });

  it('tells people with similar or equal names apart', async () => {
    const { view } = await look([...posts, { text: 'music', site: 'x.com', author: 'Ada Kim', authorUrl: 'https://x.com/other-ada' }]);
    expect(view({ site: 'x.com' }).authors.map(({ value, count }) => [value, count])).toEqual([['https://x.com/ada', 1], ['https://x.com/joada', 1], ['https://x.com/other-ada', 1], ['x.com ada kim', 1]]);
    expect((await look(posts)).view().authors[0]).toEqual({ value: 'https://x.com/ada', count: 2 });
    expect((await look([{ text: 'nobody knows who' }, { text: 'nor whose', authorUrl: 'https://x.com/ada' }])).view().authors).toEqual([]);
  });

  it('keep the author somebody chose, whatever becomes known about people of that name', async () => {
    const ada = { site: 'x.com', author: 'Ada Kim' };
    const unnamed = [{ ...ada, text: 'one' }, { ...ada, text: 'two', author: 'ADA  KIM' }];
    const known = { ...ada, text: 'three', authorUrl: 'https://x.com/ada' };
    const other = { ...ada, text: 'four', authorUrl: 'https://x.com/other-ada' };
    /** What was chosen among some posts, and what it lists when there are others. */
    const choose = async (posts, key) => {
      const author = authorToChoose((await look(posts)).studied, key);
      expect(author.name).toBe('Ada Kim');
      return async (...later) => {
        const { studied, view } = await look(later);
        return view({ author }).list.map((i) => studied.posts[i].text).sort();
      };
    };

    // Without an address, until one is known.
    const byName = await choose([{ ...ada, text: 'zero' }, unnamed[1], unnamed[0]], 'x.com ada kim');
    expect(await byName(...unnamed)).toEqual(['one', 'two']);
    expect(await byName(...unnamed, known)).toEqual(['one', 'three', 'two']);
    expect(await byName(...unnamed, known, other)).toEqual(['one', 'two']);
    const byNobody = await choose([unnamed[1], unnamed[0], known, other], 'x.com ada kim');
    expect(await byNobody(...unnamed, known, other)).toEqual(['one', 'two']);
    expect(await byNobody(...unnamed, known)).toEqual(['one', 'three', 'two']);

    // With an address, until a second person has the name.
    const byAddress = await choose([...unnamed, known], 'https://x.com/ada');
    expect(await byAddress(...unnamed, known, other)).toEqual(['one', 'three', 'two']);
    expect(await byAddress(...unnamed)).toEqual(['one', 'two']);
    expect(await byAddress(other)).toEqual([]);
    // Whoever is the only one of that name now has the posts without an address, and the number beside them says so.
    expect(await byAddress(...unnamed, other)).toEqual([]);

    // One of two people from the beginning: the posts that can be by either are not in the list, as the number beside it said.
    const one = await choose([...unnamed, known, other], 'https://x.com/ada');
    expect(await one(...unnamed, known, other)).toEqual(['three']);
  });
});

describe('ignore lists', () => {
  it('hide posts, but never a favourite or a kept one', async () => {
    const { view, rows } = await look([{ text: 'robots', author: 'Bob' }, { text: 'robots', author: 'Bob', favourite: true }, { text: 'robots', author: 'Bob', kept: true }, { text: 'trains' }], [{ text: 'robots', collects: false }], { ignored: { authors: ['bob'] } });
    expect([rows(view().list), rows(view({ prompt: 'robots' }).list)]).toEqual([[4, 3, 2], [3, 2]]);
    expect([view().ignored, view({ words: 'trains' }).ignored]).toEqual([1, 0]);
  });

  it('count only what was collected: a possible match or a skipped post was in no list', async () => {
    const posts = [{ text: 'robots', author: 'Bob' }, { text: 'nearly robots', author: 'Bob', collected: false }, { text: 'gardens', author: 'Bob', collected: false }];
    expect((await look(posts, [{ text: 'robots' }], { ignored: { authors: ['bob'] } })).view()).toMatchObject({ list: [], possible: [], ignored: 1 });
  });

  it('do not let an ignored topic hide a match', async () => {
    const posts = [{ text: 'robots', topic: 't3' }, { text: 'gardens', topic: 't3' }];
    expect((await look(posts, [{ text: 'robots' }], { ignored: { topics: ['t3'] } })).view()).toMatchObject({ list: [0], ignored: 1 });
    expect((await look(posts, [], { ignored: { topics: ['t3'] } })).view()).toMatchObject({ list: [], ignored: 2 });
  });
});
