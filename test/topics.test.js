/** Topics: a fixed list of labels, given by a small layer on top of the bundled model. */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from '../lib/engine/engine.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { computeTopics, topicName, TOPICS } from '../lib/matching/topics.js';

/** @param {string} path */
const openFile = async (path) => new Response(await readFile(path));

/** @type {import('../lib/engine/engine.js').Engine} */
let engine;
beforeAll(async () => {
  engine = await loadEngine(openFile);
});

/** The computed topics of some posts, by name. @param {string[]} texts @param {string[]} [hidden] */
async function topicsOf(texts, hidden = []) {
  const table = await VectorTable.create(openFile);
  texts.forEach((text, position) => table.set(position, engine.readPost(text).vector));
  return computeTopics(table, hidden).map(topicName);
}

describe('computed topics', () => {
  const posts = {
    Jobs: 'We are hiring two bakers for our new shop near the station. Early shifts, paid training, start in March.',
    Weather: 'Heavy rain and strong wind tomorrow, with snow above 800 metres. Minus two degrees at night.',
    Sports: 'Our team won the cup final 3-1 after extra time. What a goal in the last minute!',
    Politics: 'The government lost the vote on the new budget and the opposition calls for elections.',
    Health: 'Five foods that lower your blood pressure, according to a cardiologist.'
  };

  it('name what a post is plainly about', async () => {
    expect(await topicsOf(Object.values(posts))).toEqual(Object.keys(posts));
  });

  it('are left out when none of them fits', async () => {
    expect(await topicsOf(['Pasta with lemon and butter: cook the pasta, melt the butter, done.'])).toEqual(['']);
  });

  it('are not made up for a post without words', async () => {
    expect(await topicsOf(['😀😀', posts.Jobs, ''])).toEqual(['', 'Jobs', '']);
  });

  it('never include one the person does not use, and do not put a far-fetched one in its place', async () => {
    const hidden = TOPICS.filter(({ name }) => name === 'Jobs').map(({ id }) => id);
    expect(await topicsOf([posts.Jobs, posts.Weather], hidden)).toEqual(['', 'Weather']);
    expect(await topicsOf(Object.values(posts), TOPICS.map(({ id }) => id))).toEqual(['', '', '', '', '']);
  });

  it('of an empty collection are none', async () => {
    expect(await topicsOf([])).toEqual([]);
  });
});

it('ids keep their names for ever: posts, ignore lists and exports of earlier versions hold them', () => {
  expect(Object.fromEntries(TOPICS.map(({ id, name }) => [id, name]))).toEqual({
    t1: 'Health', t2: 'Jobs', t3: 'Politics', t4: 'Tech/AI', t5: 'Weather', t6: 'Ad', t7: 'News', t8: 'Entertainment', t9: 'Promotion',
    t10: 'Personal Opinion', t11: 'Portfolio', t12: 'Product Showcase', t13: 'Immigration', t14: 'Migration', t15: 'Study',
    t16: 'International News', t17: 'Sports', t18: 'Events', t19: 'Blog', t20: 'Vlog', t21: 'Culture', t22: 'NGO', t23: 'Policy', t24: 'Release', t25: 'History'
  });
  expect(topicName('t2')).toBe('Jobs');
  expect(topicName('t99')).toBe('');
  expect(topicName(null)).toBe('');
});
