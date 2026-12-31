/**
 * Chrome for Testing with the built extension (`npm run build` first). Google Chrome itself no longer loads an
 * extension from the command line.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

/** EXTENSION=dist/other tests another build. */
export const BUILT = path.resolve(import.meta.dirname, '../../..', process.env.EXTENSION ?? 'dist/ext');

/**
 * @param {{ extension?: string, allow?: string[], profile?: string, headless?: boolean, viewport?: { width: number, height: number }, scale?: number, keepsPages?: boolean }} [options]
 *   `allow`: pages of added sites, e.g. 'https://example.com/*', that count as allowed by the person: nobody can answer
 *   Chrome's question in a test. `profile`: a folder kept from an earlier start, for tests that restart the browser.
 *   `keepsPages`: a page comes back as it was left with the Back button, as in every Chrome that Playwright has not started
 */
export async function startExtension({ extension = BUILT, allow = [], profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scrollcollector-')), headless = true, viewport = { width: 420, height: 800 }, scale = 1, keepsPages = false } = {}) {
  if (!fs.existsSync(path.join(extension, 'manifest.json'))) throw new Error(`${extension} is missing: run \`npm run build\`.`);
  if (allow.length) extension = copyThatMayRead(extension, allow, profile);
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless,
    viewport,
    deviceScaleFactor: scale,
    ignoreDefaultArgs: keepsPages ? ['--disable-back-forward-cache'] : [],
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const root = `chrome-extension://${new URL(worker.url()).host}/`;
  /** Everything that went wrong in any page of the extension. */
  const errors = /** @type {string[]} */ ([]);
  context.on('weberror', (error) => errors.push(String(error.error())));
  context.on('console', (message) => {
    if (message.type() === 'error' && (message.page()?.url() ?? '').startsWith(root)) errors.push(message.text());
  });

  return {
    context,
    worker,
    root,
    profile,
    errors,
    /** Opens the panel as a tab: the same page as in the side panel. */
    async openPanel() {
      const panel = await context.newPage();
      await panel.goto(`${root}panel.html`);
      return panel;
    },
    /** Applies changes of settings the way the panel does (lib/settings/changes.js). @param {import('@playwright/test').Page} panel @param {...object} changes */
    async change(panel, ...changes) {
      for (const change of changes) {
        const answer = await panel.evaluate((value) => chrome.runtime.sendMessage({ type: 'CHANGE_SETTINGS', change: value }), change);
        if (!answer.ok) throw new Error(answer.error);
      }
    },
    /** @param {{ keepProfile?: boolean }} [how] */
    async stop({ keepProfile = false } = {}) {
      await context.close();
      if (!keepProfile) fs.rmSync(profile, { recursive: true, force: true });
    }
  };
}

/** A copy of the build whose manifest has the pages as given. It lives in the profile, so its id stays the same there. @param {string} extension @param {string[]} pages @param {string} profile */
function copyThatMayRead(extension, pages, profile) {
  const copy = path.join(profile, 'extension-under-test');
  fs.cpSync(extension, copy, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
  manifest.host_permissions.push(...pages);
  fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(manifest));
  return copy;
}
