import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { VectorTable } from '../lib/engine/vectors.js';
import { compileIgnoreRules } from '../lib/matching/ignore.js';
import { fingerprint } from '../lib/matching/matching.js';
import { defaultSettings } from '../lib/settings/settings.js';
import { arrange, matchesOf, NO_CHOICES, study } from '../panel/view.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const openFile = async (path) => new Response(await readFile(path));
let engine;
beforeAll(async () => {
  engine = await createFakeEngine().load();
});

/** @param {object[]} posts newest last @param {object[]} [prompts] @param {object} [more] */
async function look(posts, prompts = [], { ignored = {}, choices = {}, ...more } = {}) {
  const table = await VectorTable.create(openFile);
  const settings = { ...defaultSettings(), ...more };
  Object.assign(settings.ignored, ignored);
  const stored = posts.map((post, i) => {
    const { vector, familiar } = engine.readPost(post.text);
    table.set(i, post.isRead === false ? new Int8Array(vector.length) : vector);
    return { row: i + 1, at: 1000 + i, site: 'x.com', url: '', author: '', authorUrl: '', ad: false, collected: true, favourite: false, kept: false, topic: null, isRead: true, familiar, answers: {}, ...post };
  });
  const read = prompts.map((prompt) => ({ id: prompt.text, name: '', enabled: true, collects: true, fingerprint: fingerprint(prompt.text), ...engine.readPrompt(prompt.text), ...prompt }));
  const studied = study({ posts: stored, table, prompts: read, knowsPrompts: true, settings, rules: compileIgnoreRules(settings.ignored) });
  return { studied, view: (/** @type {object} */ now = {}) => arrange(studied, { ...NO_CHOICES, ...choices, ...now }), rows: (positions) => positions.map((i) => stored[i].row) };
}

describe('without a prompt', () => {
  it('lists everything collected, newest first', async () => {
    const { view, rows } = await look([{ text: 'one' }, { text: 'two' }, { text: 'three', collected: false }]);
    expect(rows(view().list)).toEqual([2, 1]);
    expect(view().all).toBe(2);
  });
});

describe('with prompts', () => {
  const posts = [{ text: 'robots' }, { text: 'nearly robots', collected: false }, { text: 'gardens' }, { text: 'robots and gardens' }, { text: 'gardens again', favourite: true }];

  it('separates matches, possible matches and posts collected earlier', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }]);
    expect(rows(view().list)).toEqual([5, 4, 1]);
    expect(rows(view().possible)).toEqual([2]);
    expect(rows(view().earlier)).toEqual([3]);
  });

  it('lists the strongest match of a chosen prompt first, or the newest', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }, { text: 'gardens' }]);
    expect(rows(view({ prompt: 'robots' }).list)).toEqual([1, 4]);
    expect(rows(view({ prompt: 'robots', order: 'newest' }).list)).toEqual([4, 1]);
    expect(rows(view({ prompt: 'robots' }).possible)).toEqual([2]);
    expect(view({ prompt: 'robots' }).earlier).toEqual([]);
  });

  it('shows what a prompt that only sorts matches, although it does not collect', async () => {
    const { view, rows } = await look(posts, [{ text: 'robots' }, { text: 'gardens', collects: false }]);
    expect(rows(view().earlier)).toEqual([3]);
    expect(rows(view({ prompt: 'gardens' }).list)).toEqual([5, 3, 4]);
    expect(view().prompts.get('gardens')).toBe(3);
  });

  it('hides nothing while a post or a prompt has not been read by the model', async () => {
    const { view, rows } = await look([{ text: 'gardens', isRead: false }, { text: 'gardens', isRead: false, collected: false }], [{ text: 'robots' }]);
    expect(rows(view().list)).toEqual([1]);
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

  it('gives every option the length of the list it opens', async () => {
    const { view } = await look(posts, [{ text: 'robots' }, { text: 'gardens' }]);
    for (const start of [{}, { site: 'x.com' }, { topic: 't2' }, { words: 'rome' }, { favourites: true }, { prompt: 'robots' }, { site: 'x.com', topic: 't2' }]) {
      const now = view(start);
      for (const [filter, options] of [['topic', now.topics], ['site', now.sites], ['author', now.authors]]) {
        for (const { value, count } of options) expect(view({ ...start, [filter]: value }).list, `${JSON.stringify(start)} ${filter}=${value}`).toHaveLength(count);
      }
      for (const [prompt, count] of now.prompts) expect(view({ ...start, prompt }).list).toHaveLength(count);
      expect(view({ ...start, prompt: null }).list).toHaveLength(now.all);
      expect(view({ ...start, favourites: true }).list).toHaveLength(now.favourites);
    }
  });

  it('tells people with similar or equal names apart', async () => {
    const { view } = await look([...posts, { text: 'music', site: 'x.com', author: 'Ada Kim', authorUrl: 'https://x.com/other-ada' }]);
    expect(view({ site: 'x.com' }).authors.map(({ value, count }) => [value, count])).toEqual([['https://x.com/ada', 1], ['https://x.com/joada', 1], ['https://x.com/other-ada', 1], ['x.com ada kim', 1]]);
    expect((await look(posts)).view().authors[0]).toEqual({ value: 'https://x.com/ada', count: 2 });
  });
});

describe('ignore lists', () => {
  it('hide posts, but never a favourite or a kept one', async () => {
    const { view, rows } = await look([{ text: 'robots', author: 'Bob' }, { text: 'robots', author: 'Bob', favourite: true }, { text: 'robots', author: 'Bob', kept: true }, { text: 'trains' }], [], { ignored: { authors: ['bob'] } });
    expect(rows(view().list)).toEqual([4, 3, 2]);
    expect(view().ignored).toBe(1);
  });

  it('do not let an ignored topic hide a match', async () => {
    const posts = [{ text: 'robots', topic: 't3' }, { text: 'gardens', topic: 't3' }];
    expect((await look(posts, [{ text: 'robots' }], { ignored: { topics: ['t3'] } })).view()).toMatchObject({ list: [0], ignored: 1 });
    expect((await look(posts, [], { ignored: { topics: ['t3'] } })).view()).toMatchObject({ list: [], ignored: 2 });
  });
});
