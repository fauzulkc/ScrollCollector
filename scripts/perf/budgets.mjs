/**
 * The budgets of docs/ARCHITECTURE.md section 2 that are times: how many milliseconds a person may have to wait.
 * `npm run perf` compares them with what it measures on a quiet computer. The browser tests allow more, because they
 * run beside each other (test/browser/helpers/speed.js).
 */
export const BUDGETS = Object.freeze({
  /** From a worker that has been stopped until the first post is decided. */
  coldStart: 1_000,
  /** Reading a post of 40 tokens with the model. */
  reading: 25,
  /** Storing 8 posts, besides the model. */
  saving: 20,
  /** From a changed prompt until the list shows it. */
  changedPrompt: 150,
  /** Opening the panel on 2,000 posts. */
  opening: 500,
  /** The same on 10,000 posts with 50 prompts, the most there can be. */
  openingTheMost: 1_500,
  /** What the panel computes for one key in the search box ... */
  key: 16,
  /** ... for one post that arrives, changes or is marked, with a few prompts ... */
  changedPost: 16,
  /** ... and with 50 prompts. */
  changedPostWithTheMost: 40
});
