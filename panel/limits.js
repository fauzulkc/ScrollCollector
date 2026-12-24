/** What the panel says about how much is stored, and for how long (lib/collection/limits.js, worker/tidy.js). Pure. */
import { MAXIMUM_COLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { count, counted } from './format.js';

/** "1,204 posts of at most 10,000". For a while there can be a few more than that: then the number stands alone. @param {number} collected */
export const postsStored = (collected) => `${counted(collected, 'post')}${collected > MAXIMUM_COLLECTED ? '' : ` of at most ${count(MAXIMUM_COLLECTED)}`}`;

/** @param {number} collected */
export const whatGoesFirst = (collected) => `${collected < MAXIMUM_COLLECTED ? 'When the collection is full,' : 'The collection is full:'} posts that no prompt matches any more go first, then the oldest. Favourites and posts you keep always stay.`;

/** Above the list, when little room is left; '' = there is enough. @param {number} collected */
export const littleRoom = (collected) => (collected > 0.9 * MAXIMUM_COLLECTED ? `${postsStored(collected)} are stored. ${whatGoesFirst(collected)}` : '');

/** What becomes of possible matches. @param {number} size @param {number} passing   how many of them are not in the collection */
export function whatPasses(size, passing) {
  if (!passing) return '';
  const those = size === 1 ? 'It is' : passing === size ? 'They are' : passing === 1 ? 'One of them is' : `${count(passing)} of them are`;
  return `${those} kept for ${UNCOLLECTED_DAYS} days at most. To hold on to ${passing === 1 ? 'it' : 'one'}, mark it as a favourite or keep it.`;
}
