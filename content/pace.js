/**
 * How much of the time of a page reading may take (docs/ARCHITECTURE.md, section 2). While something is read here,
 * nobody can scroll or type there.
 */

/** Milliseconds of work after which the page has its turn. One post is never read in pieces. */
const LONGEST_WORK = 4;
/** What takes no longer than this many milliseconds may be done at once after a click: nobody notices it. */
const UNNOTICED = 50;
/** A post with fewer elements is read within that time. If the clock says more, the computer was busy, or the reader had only just started. */
const MANY = 500;
/** Work that is done again and again rests this many times as long as it took: it gets at most 3 percent of the time. */
const REST = 30;

/** Whether a person would notice that a post is read again. @param {Element} post @param {number} time   milliseconds that reading it took */
export const isNoticed = (post, time) => time > UNNOTICED && post.getElementsByTagName('*').length >= MANY;

/** The rest after work that is done again and again. */
export function createRest() {
  let end = -Infinity;
  /** @returns {number} milliseconds until the work may go on, 0 = now */
  const left = () => Math.max(0, end - performance.now());
  /** @param {number} milliseconds */
  const add = (milliseconds) => {
    end = performance.now() + left() + milliseconds;
  };
  return {
    left,
    add,
    /** @param {number} duration   of the work, in milliseconds */
    after: (duration) => add(duration * REST),
    /** @returns {number} the milliseconds that were left of it */
    end() {
      const rest = left();
      end = -Infinity;
      return rest;
    }
  };
}

/**
 * @typedef {object} Job
 * @property {Set<Element>} elements
 * @property {(element: Element) => void} handle
 * @property {() => number} rest   milliseconds until it may go on
 */

/**
 * Does the jobs of a page piece by piece, and lets the page have its turn between them.
 * @param {Job[]} jobs   the most urgent one first
 */
export function createWork(jobs) {
  const order = [...jobs];
  let timer = 0;

  /** Does as much as fits into one piece of work. */
  function work() {
    clearTimeout(timer);
    const end = performance.now() + LONGEST_WORK;
    const waiting = () => order.filter(({ elements }) => elements.size > 0);
    for (const job of waiting()) {
      if (performance.now() > end) {
        // Next time it is the first: a page that never stops adding things must not keep them from being read.
        order.push(...order.splice(0, order.indexOf(job)));
        break;
      }
      if (job.rest() > 0) continue;
      for (const element of job.elements) {
        job.elements.delete(element);
        job.handle(element);
        if (performance.now() > end) break;
      }
    }
    const rest = Math.min(...waiting().map((job) => job.rest()));
    if (rest < Infinity) timer = setTimeout(work, rest);
  }

  return { work, stop: () => clearTimeout(timer) };
}
