/** What the panel says about the limits of the collection has to be what worker/tidy.js does. */
import { describe, expect, it } from 'vitest';
import { MAXIMUM_COLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { littleRoom, postsStored, whatGoesFirst, whatPasses } from '../panel/limits.js';

const RULE = 'posts that no prompt matches any more go first, then the oldest. Favourites and posts you keep always stay.';

describe('how full the collection is', () => {
  it('is told in numbers that make sense, also when there are a few more than fit', () => {
    expect([1, 9_812, 10_000, 10_059].map(postsStored)).toEqual(['1 post of at most 10,000', '9,812 posts of at most 10,000', '10,000 posts of at most 10,000', '10,059 posts']);
    expect(MAXIMUM_COLLECTED).toBe(10_000);
  });

  it('comes with what goes first', () => {
    expect(whatGoesFirst(3)).toBe(`When the collection is full, ${RULE}`);
    expect(whatGoesFirst(MAXIMUM_COLLECTED)).toBe(`The collection is full: ${RULE}`);
  });

  it('stands above the list when little room is left', () => {
    expect(littleRoom(9_000)).toBe('');
    expect(littleRoom(9_001)).toBe(`9,001 posts of at most 10,000 are stored. When the collection is full, ${RULE}`);
    expect(littleRoom(10_059)).toBe(`10,059 posts are stored. The collection is full: ${RULE}`);
  });
});

describe('possible matches', () => {
  it('say how long they stay and how to hold on to one, except those that were collected before', () => {
    expect(UNCOLLECTED_DAYS).toBe(14);
    expect([[4, 4], [1, 1], [4, 3], [4, 1], [4, 0]].map(([size, passing]) => whatPasses(size, passing))).toEqual([
      'They are kept for 14 days at most. To hold on to one, mark it as a favourite or keep it.',
      'It is kept for 14 days at most. To hold on to it, mark it as a favourite or keep it.',
      '3 of them are kept for 14 days at most. To hold on to one, mark it as a favourite or keep it.',
      'One of them is kept for 14 days at most. To hold on to it, mark it as a favourite or keep it.',
      ''
    ]);
  });
});
