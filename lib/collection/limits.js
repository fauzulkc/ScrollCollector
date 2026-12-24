/** How much is stored, and for how long. */

/** Most posts in the collection. When it is full, the oldest ones that no prompt matches any more go first, then the oldest. */
export const MAXIMUM_COLLECTED = 10_000;
/** Possible matches, and posts remembered for a new prompt: the newest of them, for a while. */
export const MAXIMUM_UNCOLLECTED = 2_000;
export const UNCOLLECTED_DAYS = 14;
/** The list of 0.11.0 or earlier after an update, in case something turns out to be missing or the person goes back. */
export const OLDER_LIST_DAYS = 30;
/** Longest name of an author. */
export const LONGEST_NAME = 200;
