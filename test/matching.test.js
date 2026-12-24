/** What a post means to the person: matches, possible matches and where a post is listed. The worker and the panel must never disagree. */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEngine } from '../lib/engine/engine.js';
import { DIMENSIONS, SIMILARITY_UNIT, VectorTable } from '../lib/engine/vectors.js';
import { activePrompts, BAND, bestBand, collectingPrompts, fingerprint, judge, judgeAll, judgeCollection, LINES, PLACE, placeOf, strengthLabel, strengthOf, UNSURE_MARGIN } from '../lib/matching/matching.js';
import { defaultSettings, STRICTNESS } from '../lib/settings/settings.js';

/** @param {string} path */
const openFile = async (path) => new Response(await readFile(path));

/** A prompt vector and post vectors whose product with it can be any whole number, so that every line can be hit exactly. */
const ofPrompt = new Int8Array(DIMENSIONS).fill(100);
ofPrompt[DIMENSIONS - 1] = 1;
/** @param {number} product */
function vectorWith(product) {
  const vector = new Int8Array(DIMENSIONS);
  vector[DIMENSIONS - 1] = product % 100;
  let hundreds = Math.trunc(product / 100);
  for (let i = 0; hundreds !== 0; i++) {
    vector[i] = Math.max(-127, Math.min(127, hundreds));
    hundreds -= vector[i];
  }
  return vector;
}
/** The smallest product whose strength reaches a line. @param {number} line */
function productAt(line) {
  let product = 0;
  while (strengthOf(product * SIMILARITY_UNIT) < line) product += 1000;
  while (strengthOf(product * SIMILARITY_UNIT) >= line) product--;
  return product + 1;
}

/** @param {object} [fields] @returns {any} */
const promptWith = (fields) => ({ id: 'p1', name: '', text: 'robots', enabled: true, collects: true, fingerprint: fingerprint('robots'), vector: ofPrompt, familiar: true, ...fields });
/** @param {number|null} product @param {object} [fields] @returns {any} */
const postWith = (product, fields) => ({ vector: product === null ? null : vectorWith(product), familiar: true, answers: {}, favourite: false, kept: false, collected: false, ...fields });

describe('bands', () => {
  it.each(STRICTNESS)('change exactly at the lines of "%s"', (strictness) => {
    const { match, possible } = LINES[strictness];
    const band = (/** @type {number} */ product) => judge(postWith(product), promptWith(), strictness).band;
    expect(band(productAt(match))).toBe(BAND.MATCH);
    expect(band(productAt(match) - 1)).toBe(BAND.POSSIBLE);
    expect(band(productAt(possible))).toBe(BAND.POSSIBLE);
    expect(band(productAt(possible) - 1)).toBe(BAND.NONE);
    expect(band(-300_000)).toBe(BAND.NONE);
  });

  it('are wider the more a person wants to see', () => {
    expect(LINES.fewer.match).toBeGreaterThan(LINES.balanced.match);
    expect(LINES.balanced.match).toBeGreaterThan(LINES.more.match);
    expect(LINES.fewer.possible).toBeGreaterThan(LINES.balanced.possible);
    expect(LINES.balanced.possible).toBeGreaterThan(LINES.more.possible);
  });

  it('never call a post or a prompt in a language the model does not read well a sure match', () => {
    const strong = productAt(0.99);
    expect(judge(postWith(strong, { familiar: false }), promptWith(), 'more').band).toBe(BAND.POSSIBLE);
    expect(judge(postWith(strong), promptWith({ familiar: false }), 'more').band).toBe(BAND.POSSIBLE);
    expect(judge(postWith(productAt(0.05), { familiar: false }), promptWith(), 'more').band).toBe(BAND.NONE);
  });

  it('are "nothing" for a post the model has not read', () => {
    expect(judge(postWith(null), promptWith(), 'more')).toEqual({ strength: 0, band: BAND.NONE });
  });

  it('take the best prompt, and "nothing" without one', () => {
    const post = postWith(productAt(0.6));
    const other = promptWith({ id: 'p2', vector: new Int8Array(DIMENSIONS) });
    const unsure = promptWith({ id: 'p3', familiar: false });
    expect(bestBand(post, [other, unsure, promptWith(), unsure], 'balanced')).toBe(BAND.MATCH);
    expect(bestBand(post, [other, unsure, other], 'balanced')).toBe(BAND.POSSIBLE);
    expect(bestBand(post, [other], 'balanced')).toBe(BAND.NONE);
    expect(bestBand(post, [], 'balanced')).toBe(BAND.NONE);
  });
});

describe('a second opinion', () => {
  /** @param {number} probability @param {object} [fields] */
  const judged = (probability, fields) => judge(postWith(0, { answers: { [fingerprint('robots')]: { probability, by: 'browser', at: 1 } }, ...fields }), promptWith(), 'balanced');

  it('wins over the model in both directions, in any language', () => {
    expect(judged(0.9)).toEqual({ strength: 0.9, band: BAND.MATCH });
    expect(judged(0.9, { familiar: false })).toEqual({ strength: 0.9, band: BAND.MATCH });
    expect(judged(0.1, { vector: vectorWith(productAt(0.99)) })).toEqual({ strength: 0.1, band: BAND.NONE });
  });

  it('that is unsure leaves the post a possible match', () => {
    for (const probability of [0.5, 0.36, 0.64]) expect(judged(probability).band, String(probability)).toBe(BAND.POSSIBLE);
    expect(judged(0.5 + UNSURE_MARGIN + 0.01).band).toBe(BAND.MATCH);
    expect(judged(0.5 - UNSURE_MARGIN - 0.01).band).toBe(BAND.NONE);
  });

  it('counts for the same words however they are written, and for no others', () => {
    expect(fingerprint('  ROBOTS\n')).toBe(fingerprint('robots'));
    expect(fingerprint('𝗿𝗼𝗯𝗼𝘁𝘀')).toBe(fingerprint('robots'));
    expect(fingerprint('robot')).not.toBe(fingerprint('robots'));
    const post = postWith(0, { answers: { [fingerprint('robots')]: { probability: 0.9, by: 'browser', at: 1 } } });
    expect(judge(post, promptWith({ text: 'gardens', fingerprint: fingerprint('gardens') }), 'balanced').band).toBe(BAND.NONE);
  });
});

it('the worker, which judges one post, and the panel, which judges them all, always say the same', async () => {
  const table = await VectorTable.create(openFile);
  const prompts = [promptWith(), promptWith({ id: 'p2', text: 'gardens', fingerprint: fingerprint('gardens'), familiar: false })];
  /** @type {any[]} */
  const posts = [];
  for (const { match, possible } of Object.values(LINES)) {
    for (const line of [match, possible]) for (const step of [-1, 0, 1]) for (const familiar of [true, false]) posts.push(postWith(productAt(line) + step, { familiar }));
  }
  for (const probability of [0, 0.35, 0.36, 0.5, 0.64, 0.65, 1]) posts.push(postWith(0, { answers: { [fingerprint('robots')]: { probability, by: 'openai', at: 1 } } }));
  posts.push(postWith(null));
  posts.forEach((post, position) => (post.vector ? table.set(position, post.vector) : table.clear(position)));

  const all = judgeCollection(posts, table, prompts);
  expect([...all.keys()]).toEqual(prompts.map((prompt) => prompt.fingerprint));
  let compared = 0;
  for (const strictness of STRICTNESS) {
    for (const prompt of prompts) {
      const { strengths, bands } = all.get(prompt.fingerprint) ?? expect.fail('This prompt was not judged.');
      posts.forEach((post, position) => {
        const { band, strength } = judge(post, prompt, strictness);
        expect({ band: bands[strictness][position], strength: strengths[position] }, `${strictness} ${position}`).toEqual({ band, strength: expect.closeTo(strength, 4) });
        compared++;
      });
      expect(judgeAll(posts, table, prompt, strictness)).toEqual({ strengths, bands: bands[strictness] });
    }
  }
  expect(compared).toBe(3 * 2 * 44);
});

describe('where a post is listed', () => {
  const { LIST, POSSIBLE, EARLIER, NOWHERE } = PLACE;
  const collected = { collected: true };
  const seen = { collected: false };

  it.each([
    ['a match', collected, true, BAND.MATCH, true, LIST],
    ['a match that was only remembered so far', seen, true, BAND.MATCH, true, LIST],
    ['a possible match', seen, true, BAND.POSSIBLE, true, POSSIBLE],
    ['a post that was a match and is only a possible one now', collected, true, BAND.POSSIBLE, true, POSSIBLE],
    ['a collected post that matches no prompt any more', collected, true, BAND.NONE, true, EARLIER],
    ['a remembered post that matches nothing', seen, true, BAND.NONE, true, NOWHERE],
    ['any collected post when no prompt collects', collected, true, BAND.NONE, false, LIST],
    ['a remembered post when no prompt collects', seen, true, BAND.NONE, false, NOWHERE],
    ['a collected post the model has not read yet: nobody has said that it does not match', collected, false, BAND.NONE, true, LIST],
    ['a remembered post the model has not read yet', seen, false, BAND.NONE, true, NOWHERE]
  ])('%s', (_, post, isRead, band, anyCollects, place) => {
    expect(placeOf(postWith(0, post), isRead, band, anyCollects)).toBe(place);
  });

  it('a favourite and a kept post are always in the list', () => {
    for (const choice of [{ favourite: true }, { kept: true }]) {
      for (const isRead of [true, false]) for (const anyCollects of [true, false]) expect(placeOf(postWith(0, choice), isRead, BAND.NONE, anyCollects)).toBe(LIST);
    }
  });
});

it('only prompts that are switched on are used, and only those that collect decide what is collected', () => {
  const settings = { ...defaultSettings(), prompts: [promptWith({ id: 'on' }), promptWith({ id: 'off', enabled: false }), promptWith({ id: 'sorts', collects: false }), promptWith({ id: 'off and sorts', enabled: false, collects: false })] };
  expect(activePrompts(settings).map(({ id }) => id)).toEqual(['on', 'sorts']);
  expect(collectingPrompts(settings).map(({ id }) => id)).toEqual(['on']);
});

it('the number beside a prompt has no percent sign and stays within 0 and 100', () => {
  expect([0, 0.004, 0.5, 0.996, 1].map(strengthLabel)).toEqual(['0', '0', '50', '100', '100']);
  expect(strengthOf(-1)).toBeGreaterThanOrEqual(0);
  expect(strengthOf(1)).toBeLessThanOrEqual(1);
});

describe('with the bundled model', () => {
  const posts = {
    bakery: 'We are hiring two bakers for our new shop near the station. Early shifts, paid training, start in March.',
    tomatoes: 'Our balcony tomatoes finally turned red. Twelve litres of soil per plant and water every single day.',
    train: 'The night train to the coast is back after nine years. I slept until we reached the sea.',
    release: 'We released version 4 of our JavaScript library today. The changelog lists two breaking changes.'
  };
  /** @type {import('../lib/engine/engine.js').Engine} */
  let engine;
  beforeAll(async () => {
    engine = await loadEngine(openFile);
  });

  it.each([
    ['Job openings for bakers', 'bakery'],
    ['Growing vegetables at home', 'tomatoes'],
    ['Travelling by night train', 'train'],
    ['Please find me all posts about night trains', 'train'],
    ['New releases of JavaScript libraries', 'release']
  ])('"%s" finds its post and none of the others', (text, wanted) => {
    const prompt = promptWith({ text, fingerprint: fingerprint(text), ...engine.readPrompt(text) });
    const found = Object.entries(posts).filter(([, post]) => judge(postWith(null, engine.readPost(post)), prompt, 'balanced').band === BAND.MATCH);
    expect(found.map(([name]) => name)).toEqual([wanted]);
  });
});
