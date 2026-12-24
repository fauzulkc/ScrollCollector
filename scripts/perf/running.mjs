/** An extension in Chrome for Testing, and what can be measured from outside whatever its version is. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { startExtension } from '../../test/browser/helpers/extension.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').CDPSession} CDPSession */
/** @typedef {Awaited<ReturnType<typeof startExtension>>} Extension */

/** Nothing here should take this long; it means that something did not happen at all. */
const TOO_LONG = 40_000;
/** After a key: longer than any panel waits for the next one, so that all its work is done. */
const UNTIL_QUIET = 250;

/** What differs from version to version is in current.mjs and version-0.11.mjs. */
export class Running {
  /** @param {Extension} extension */
  constructor(extension) {
    this.extension = extension;
    /** The page of the panel, from openPanel() on. @type {Page} */
    this.panel = /** @type {any} */ (undefined);
    /** A page of a site that is read, from visit() on. @type {{ session: CDPSession, reader: number }|undefined} */
    this.site = undefined;
  }

  /**
   * Starts an extension with a new profile, lets `fill` put something into it, and starts it again, so that what
   * filling left in memory is gone.
   * @param {string} folder
   * @param {(extension: Extension) => Promise<void>} fill
   */
  static async restarted(folder, fill) {
    const first = await startExtension({ extension: folder });
    let isFilled = false;
    try {
      await fill(first);
      isFilled = true;
    } finally {
      await first.stop({ keepProfile: isFilled });
    }
    return startExtension({ extension: folder, profile: first.profile });
  }

  [Symbol.asyncDispose]() {
    return this.extension.stop();
  }

  /** Opens a page without posts, on a site that is read. */
  async visit() {
    const { context, root } = this.extension;
    await context.route('https://x.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Empty feed</title>' }));
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    /** @type {Promise<number>} */
    const reader = new Promise((resolve) => session.on('Runtime.executionContextCreated', ({ context: world }) => {
      if (`${world.origin}/` === root) resolve(world.id);
    }));
    await session.send('Runtime.enable');
    await page.goto('https://x.com/home');
    this.site = { session, reader: await reader };
    return this.site;
  }

  /**
   * Runs a function where the extension's page reader runs: only from there posts are accepted.
   * @template Argument, Result
   * @param {(argument: Argument) => Promise<Result>} task
   * @param {Argument} argument
   * @returns {Promise<Result>}
   */
  async asPageReader(task, argument) {
    const { session, reader } = this.site ?? (await this.visit());
    const { result, exceptionDetails } = await Promise.race([
      session.send('Runtime.evaluate', { expression: `(${task})(${JSON.stringify(argument)})`, contextId: reader, awaitPromise: true, returnByValue: true }),
      wait(TOO_LONG, undefined, { ref: false }).then(() => { throw new Error('The extension did not answer.'); })
    ]);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  /** Stops the worker, as Chrome does when it was not needed for half a minute, and waits until its process has ended. */
  async rest() {
    const { session } = this.site ?? (await this.visit());
    await session.send('ServiceWorker.enable');
    await until(async () => {
      // Again and again: a worker that is just starting does not hear it.
      await session.send('ServiceWorker.stopAllWorkers');
      return this.processes().length === 0;
    }, 'The processes of the extension did not end.');
  }

  /**
   * @param {string} address   of the panel's page, below the extension
   * @param {string} words     of the post that is drawn first
   * @returns {Promise<number>} milliseconds until it was on the screen
   */
  async open(address, words) {
    this.panel = await this.extension.context.newPage();
    await this.panel.addInitScript(watchDrawing, { words, patience: TOO_LONG });
    await this.panel.goto(this.extension.root + address, { waitUntil: 'commit' });
    return this.panel.evaluate(() => /** @type {any} */ (window).opened);
  }

  /** Milliseconds the panel's main thread computes because of one key. @param {string} key */
  async press(key) {
    const session = await this.extension.context.newCDPSession(this.panel);
    // Time of the processor, not of the clock: other programs that are busy do not count.
    await session.send('Performance.enable', { timeDomain: 'threadTicks' });
    const worked = async () => 1000 * ((await session.send('Performance.getMetrics')).metrics.find(({ name }) => name === 'TaskDuration')?.value ?? NaN);
    const before = await worked();
    await this.panel.keyboard.press(key);
    await wait(UNTIL_QUIET);
    const milliseconds = (await worked()) - before;
    await session.detach();
    return milliseconds;
  }

  /** Scrolls the list of the panel down by some screens. */
  async scroll() {
    await this.panel.mouse.move(200, 600);
    await this.panel.mouse.wheel(0, 4_000);
    await wait(100);
  }

  /** Every node of the panel's page, texts included. @returns {Promise<number>} */
  countNodes() {
    return this.panel.evaluate(() => {
      const nodes = document.createTreeWalker(document);
      let count = 1;
      while (nodes.nextNode()) count++;
      return count;
    });
  }

  /** The processes of this browser that belong to the extension. @returns {number[]} */
  processes() {
    const all = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter((found) => found !== null)
      .map(([, process, parent, command]) => ({ process: Number(process), parent: Number(parent), command }));
    const family = new Set(all.filter(({ command }) => command.includes(`--user-data-dir=${this.extension.profile}`)).map(({ process }) => process));
    for (let before = 0; before !== family.size;) {
      before = family.size;
      for (const { process, parent } of all) if (family.has(parent)) family.add(process);
    }
    return all.filter(({ process, command }) => family.has(process) && command.includes('--extension-process')).map(({ process }) => process);
  }

  /** Megabytes of memory of these processes; what they share with others counts in parts (the Pss of Linux). */
  memory() {
    const kilobytes = this.processes().map((process) => Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${process}/smaps_rollup`, 'utf8'))?.[1]));
    return kilobytes.reduce((sum, part) => sum + part, 0) * 1024 / 1e6;
  }
}

/** Runs in the panel before its own code: tells when some words are on the screen. @param {{ words: string, patience: number }} what */
function watchDrawing({ words, patience }) {
  const panel = /** @type {any} */ (window);
  panel.whenDrawn = (/** @type {string} */ wanted) => new Promise((resolve, reject) => {
    const from = performance.now();
    const look = () => {
      // The words are in the page before the frame is painted; the timer runs after it.
      if (document.body?.textContent.includes(wanted)) setTimeout(() => resolve(performance.now()));
      else if (performance.now() - from > patience) reject(new Error(`The panel did not show the post "${wanted}".`));
      else requestAnimationFrame(look);
    };
    look();
  });
  panel.opened = panel.whenDrawn(words);
}

/** @param {() => boolean|Promise<boolean>} check @param {string} problem */
export async function until(check, problem) {
  for (const from = performance.now(); !(await check()); await wait(20)) if (performance.now() - from > TOO_LONG) throw new Error(problem);
}
