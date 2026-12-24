/** The table the panel keeps its posts in. A vector at the wrong position would show a post under the wrong prompt. */
import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { DIMENSIONS, similarity, SIMILARITY_UNIT, VectorTable } from '../lib/engine/vectors.js';

/** The same numbers in every run. */
let seed = 1;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
const randomVector = () => Int8Array.from({ length: DIMENSIONS }, () => Math.floor(random() * 255) - 127);
const nothing = new Int8Array(DIMENSIONS);

/** @type {VectorTable} */
let table;
beforeEach(async () => {
  table = await VectorTable.create(async (path) => new Response(await readFile(path)));
});

/** @param {Int8Array[]} posts   what the table should hold, by position */
function expectToHold(posts) {
  const prompt = randomVector();
  expect(table.length).toBe(posts.length);
  expect([...table.similarities(prompt)]).toEqual(posts.map((post) => Math.fround(similarity(prompt, post))));
}

describe('VectorTable', () => {
  it('compares a prompt with every post like the plain calculation does', () => {
    const posts = Array.from({ length: 7 }, randomVector);
    posts.forEach((post, position) => table.set(position, post));
    expectToHold(posts);
  });

  it('does not lose count with the largest numbers there are', () => {
    const [highest, lowest] = [new Int8Array(DIMENSIONS).fill(127), new Int8Array(DIMENSIONS).fill(-127)];
    table.set(0, highest);
    table.set(1, lowest);
    expect([...table.products(highest)]).toEqual([DIMENSIONS * 127 * 127, -DIMENSIONS * 127 * 127]);
  });

  it('takes several vectors at once, end to end', () => {
    const posts = Array.from({ length: 3 }, randomVector);
    table.set(0, posts[0]);
    table.set(1, Int8Array.from([...posts[1], ...posts[2]]));
    expectToHold(posts);
  });

  it('keeps every post at its place while posts are added, replaced, forgotten and removed in any order', () => {
    /** @type {Int8Array[]} */
    const posts = [];
    for (let step = 1; step <= 600; step++) {
      const at = Math.floor(random() * posts.length);
      const action = random();
      if (!posts.length || action < 0.5) {
        posts.push(randomVector());
        table.set(posts.length - 1, posts[posts.length - 1]);
      } else if (action < 0.65) {
        posts[at] = randomVector();
        table.set(at, posts[at]);
      } else if (action < 0.75) {
        posts[at] = nothing;
        table.clear(at);
      } else {
        const last = /** @type {Int8Array} */ (posts.pop());
        if (at < posts.length) posts[at] = last;
        table.remove(at);
      }
      if (step % 40 === 0) expectToHold(posts);
    }
  });

  it('is empty again when the last post is removed', () => {
    table.set(0, randomVector());
    table.remove(0);
    expectToHold([]);
  });

  it('finds nothing alike at a position that was cleared, also at the end, where a post the model has not read yet is put', () => {
    table.set(0, randomVector());
    table.clear(1);
    table.clear(0);
    expectToHold([nothing, nothing]);
  });

  it('grows to a full collection and keeps what it held', () => {
    const [prompt, first, last] = [randomVector(), randomVector(), randomVector()];
    table.set(0, first);
    for (let position = 1; position < 11_999; position++) table.clear(position);
    table.set(11_999, last);
    const similarities = [...table.similarities(prompt)];
    expect(similarities).toHaveLength(12_000);
    expect([similarities.shift(), similarities.pop()]).toEqual([similarity(prompt, first), similarity(prompt, last)].map(Math.fround));
    expect(new Set(similarities)).toEqual(new Set([0]));
  });

  it('compares a prompt with only some of the posts, in the order they are asked for', () => {
    const posts = Array.from({ length: 9 }, randomVector);
    posts.forEach((post, position) => table.set(position, post));
    const prompt = randomVector();
    for (const positions of [[], [4], [8, 0, 3], [1, 2, 3, 7], [0, 1, 2, 3, 4, 5, 6, 7, 8]]) {
      const some = table.part(positions);
      expect(some.length).toBe(positions.length);
      expect([...some.products(prompt)].map((product) => product * SIMILARITY_UNIT)).toEqual(positions.map((position) => similarity(prompt, posts[position])));
    }
    expectToHold(posts);
  });

  it('names the file when it cannot be opened', async () => {
    await expect(VectorTable.create(() => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('lib/engine/encoder.wasm could not be opened');
  });
});

it('a vector of length one is as alike as can be to itself and the opposite of its opposite', () => {
  const vector = new Int8Array(DIMENSIONS).fill(26); // 26 / 508 is the size of each of 384 equal numbers
  const opposite = vector.map((value) => -value);
  expect(similarity(vector, vector)).toBeCloseTo(1, 1);
  expect(similarity(vector, opposite)).toBeCloseTo(-1, 1);
  expect(similarity(vector, nothing)).toBe(0);
  expect(SIMILARITY_UNIT).toBeCloseTo(1 / 508 ** 2, 12);
});
