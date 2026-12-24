/** How fast a page is, and whether that keeps a budget (scripts/perf/budgets.mjs). */
import { setTimeout as wait } from 'node:timers/promises';
import { expect } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */

/** The tests run beside each other, often beside other programs too: everything may take so many times its budget. */
const WHEN_BUSY = 2.5;
/** What is too slow is too slow every time, but a computer can be very busy for a moment: then it is measured again, so often at most. */
const ROUNDS = 3;

/**
 * Checks a budget: the middle of several tries counts.
 * @param {string} what
 * @param {number} budget   milliseconds
 * @param {() => Promise<number[]>} measure   several times
 */
export async function expectToKeep(what, budget, measure) {
  const measured = async () => {
    const times = await measure();
    console.log(`${what}: ${times.map((time) => time.toFixed(0)).join(' ')} ms`);
    return middle(times);
  };
  const limit = budget * WHEN_BUSY;
  let time = await measured();
  for (let round = 1; round < ROUNDS && time >= limit; round++) time = await measured();
  expect(time, `${what}, in milliseconds`).toBeLessThan(limit);
}

/** Longer than any panel waits before it goes on with something: then all of the work is counted. */
const UNTIL_QUIET = 250;

/**
 * How long the main thread of a page computes because of something: what keeps it from answering a person. It is time
 * of the processor, not of the clock, so other programs that are busy hardly count.
 * @param {Page} page
 * @param {() => Promise<unknown>} act
 * @returns {Promise<number>} milliseconds
 */
export async function computingOf(page, act) {
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable', { timeDomain: 'threadTicks' });
  const worked = async () => 1000 * ((await session.send('Performance.getMetrics')).metrics.find(({ name }) => name === 'TaskDuration')?.value ?? NaN);
  const before = await worked();
  await act();
  await wait(UNTIL_QUIET);
  const milliseconds = (await worked()) - before;
  await session.detach();
  return milliseconds;
}

/**
 * Opens the panel again and again.
 * @param {Page} panel
 * @param {number} times
 * @returns {Promise<number[]>} milliseconds until the first cards are in the page
 */
export async function openingTimes(panel, times) {
  await panel.addInitScript(() => {
    new MutationObserver((_, watcher) => {
      if (!document.querySelector('.card')) return;
      watcher.disconnect();
      /** @type {any} */ (window).drawnAfter = performance.now();
    }).observe(document, { childList: true, subtree: true });
  });
  const values = [];
  for (let i = 0; i < times; i++) {
    await panel.reload();
    await panel.locator('.card').first().waitFor();
    values.push(await panel.evaluate(() => /** @type {any} */ (window).drawnAfter));
  }
  return values;
}

/** The one in the middle, so that a slow moment does not count. @param {number[]} times */
export const middle = (times) => times.toSorted((one, other) => one - other)[Math.floor(times.length / 2)];
