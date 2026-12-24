/** What `npm run perf` measures: the budgets of docs/ARCHITECTURE.md section 2, and the same for other sizes to compare. */
import { readFolder, sizeOf, zip } from '../build.mjs';
import { LARGEST_PACKAGE } from '../check-release.mjs';
import { BUDGETS } from './budgets.mjs';
import { newText } from './posts.mjs';

/**
 * One line of the table.
 * @typedef {object} Measured
 * @property {string} what
 * @property {'MB'|'ms'|'nodes'} unit
 * @property {number} [budget]   the most it may be
 * @property {number[]} values   each time it was measured; the median counts
 */

/** @typedef {typeof import('./current.mjs').Current | typeof import('./version-0.11.mjs').Version011} Version   how to use the build */
/** @typedef {{ how: string, measure: (version: Version, folder: string) => AsyncGenerator<Measured> }} Scenario */

/** @typedef {{ posts: number, prompts: number, budget?: number }} Size   of a collection; one without a budget is there to compare */

/** Everything is measured this often, so that one slow moment does not count ... */
const TIMES = 5;
/** ... but nothing is started again after so many milliseconds: a scenario should take less than a minute. */
const LONG_ENOUGH = 20_000;
/** What takes a few milliseconds changes from time to time by as much as it takes: more values, a steadier median. */
const TIMES_IF_SHORT = 15;

/** @type {Readonly<Record<string, Scenario>>} */
export const SCENARIOS = Object.freeze({
  package: {
    how: 'the files of the build, and the zip file the store gets',
    async *measure(_version, folder) {
      const files = await readFolder(folder);
      yield { what: 'Package, unpacked', unit: 'MB', values: [sizeOf(files) / 1e6] };
      yield { what: 'Package to download', unit: 'MB', budget: LARGEST_PACKAGE / 1e6, values: [zip(files).length / 1e6] };
    }
  },

  start: {
    how: 'the worker is stopped, then a page sends a new post, until it is decided',
    async *measure(version, folder) {
      await using running = await version.start(folder, { posts: 0, prompts: 1 });
      yield { what: 'Cold start until the first post is decided', unit: 'ms', budget: BUDGETS.coldStart, values: await repeat(async () => {
        await running.rest();
        return running.decide([newText(40)]);
      }) };
    }
  },

  read: {
    how: '8 new posts in one message, less the time of 8 posts the model does not have to read, per post',
    async *measure(version, folder) {
      await using running = await version.start(folder, { posts: 0, prompts: 0 });
      await running.decideWithoutModel(1); // loads the model
      for (const { tokens, budget } of [{ tokens: 40, budget: BUDGETS.reading }, { tokens: 256, budget: undefined }]) {
        yield { what: `Reading a post of ${tokens} tokens`, unit: 'ms', budget, values: await repeat(async () => {
          const texts = Array.from({ length: 8 }, () => newText(tokens));
          return ((await running.decide(texts)) - (await running.decideWithoutModel(8))) / 8;
        }) };
      }
    }
  },

  save: {
    how: 'a page sends 8 posts the model does not have to read, until all are stored',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 0, prompts: 0 }, { posts: 2_000, prompts: 0 }, { posts: 10_000, prompts: 0, budget: BUDGETS.saving }])) {
        await using running = await version.start(folder, size);
        await running.decideWithoutModel(1); // loads the model
        yield { what: `Saving 8 posts, ${size.posts.toLocaleString('en')} stored`, unit: 'ms', budget: size.budget, values: await repeat(() => running.decideWithoutModel(8), TIMES_IF_SHORT) };
      }
    }
  },

  prompt: {
    how: 'from the change until the newest post of the other subject is on the screen; 0.11.0: until every post was decided again',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 2_000, prompts: 1 }, { posts: 10_000, prompts: 1, budget: BUDGETS.changedPrompt }, { posts: 10_000, prompts: 50, budget: BUDGETS.changedPrompt }])) {
        await using running = await version.start(folder, size);
        await running.openPanel();
        yield { what: `Changed prompt, ${wordsFor(size)}`, unit: 'ms', budget: size.budget, values: await repeat(() => running.changePrompt()) };
      }
    }
  },

  open: {
    how: 'the worker is stopped, then the panel is opened, until the newest post is on the screen',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 2_000, prompts: 1, budget: BUDGETS.opening }, { posts: 10_000, prompts: 1 }, { posts: 10_000, prompts: 50, budget: BUDGETS.openingTheMost }])) {
        await using running = await version.start(folder, size);
        yield { what: `Opening the panel, ${wordsFor(size)}`, unit: 'ms', budget: size.budget, values: await repeat(async () => {
          await running.rest();
          const milliseconds = await running.openPanel();
          await running.panel.close();
          return milliseconds;
        }) };
      }
    }
  },

  search: {
    how: 'what the main thread of the panel computes in the quarter of a second after a key (time of the processor, not of the clock)',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 2_000, prompts: 1 }, { posts: 10_000, prompts: 1, budget: BUDGETS.key }, { posts: 10_000, prompts: 50, budget: BUDGETS.key }])) {
        await using running = await version.start(folder, size);
        await running.openPanel();
        await running.panel.locator(running.search).click();
        const values = [];
        for (const key of 'soup in town') values.push(await running.computing(() => running.panel.keyboard.press(key)));
        yield { what: `One key in the search box, ${wordsFor(size)}`, unit: 'ms', budget: size.budget, values };
      }
    }
  },

  change: {
    how: 'what the main thread of the panel computes until a quarter of a second after the post was stored (time of the processor)',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 2_000, prompts: 1 }, { posts: 10_000, prompts: 5, budget: BUDGETS.changedPost }, { posts: 10_000, prompts: 50, budget: BUDGETS.changedPostWithTheMost }])) {
        await using running = await version.start(folder, size);
        await running.openPanel();
        await running.decide([newText(40)]); // loads the model
        yield { what: `A post arrives, ${wordsFor(size)}`, unit: 'ms', budget: size.budget, values: await repeat(() => running.computing(() => running.decide([newText(40)])), TIMES_IF_SHORT) };
        let number = 100;
        yield { what: `A new favourite, ${wordsFor(size)}`, unit: 'ms', budget: size.budget, values: await repeat(() => running.computing(() => running.mark(++number)), TIMES_IF_SHORT) };
      }
    }
  },

  memory: {
    how: 'the processes of the extension after a post was read, with the panel open; memory shared with other processes counts in parts (the Pss of Linux)',
    async *measure(version, folder) {
      await using running = await version.start(folder, { posts: 2_000, prompts: 1 });
      await running.openPanel();
      yield { what: 'Memory with model and panel, 2,000 posts', unit: 'MB', budget: 150, values: await repeat(async () => {
        await running.decide([newText(40)]);
        return running.memory();
      }) };
    }
  },

  nodes: {
    how: 'every node of the page, texts included: the most there were while scrolling through the list',
    async *measure(version, folder) {
      for (const size of sizesFor(version, [{ posts: 2_000, prompts: 1 }, { posts: 10_000, prompts: 1 }])) {
        await using running = await version.start(folder, size);
        await running.openPanel();
        let most = await running.countNodes();
        for (let i = 0; i < 20; i++) {
          await running.scroll();
          most = Math.max(most, await running.countNodes());
        }
        yield { what: `Nodes in the panel, ${wordsFor(size)}`, unit: 'nodes', budget: 3_000, values: [most] };
      }
    }
  }
});

/** Those a version can have. @param {Version} version @param {Size[]} sizes */
const sizesFor = ({ most }, sizes) => sizes.filter(({ posts, prompts }) => posts <= most.posts && prompts <= most.prompts);

/** @param {Size} size */
const wordsFor = ({ posts, prompts }) => `${posts.toLocaleString('en')} posts${prompts > 1 ? `, ${prompts} prompts` : ''}`;

/** @param {() => Promise<number>} measure @param {number} [times] */
async function repeat(measure, times = TIMES) {
  const values = [];
  for (const from = performance.now(); values.length < times && performance.now() - from < LONG_ENOUGH;) values.push(await measure());
  return values;
}
