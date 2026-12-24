/** The profile of somebody who had 0.11.0, for tests that start the new build there. */
import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { startExtension } from './extension.js';

const NEWER = path.resolve(import.meta.dirname, '../../..', process.env.EXTENSION ?? 'dist/ext');

/** The storage of 0.11.0, and nothing else of it. */
const STORAGE_ONLY = { manifest_version: 3, name: 'ScrollCollector', version: '0.11.0', permissions: ['storage', 'unlimitedStorage'], host_permissions: ['<all_urls>'], background: { service_worker: 'background.js' } };

/**
 * @param {string} folder   an empty one
 * @param {object} stored   what 0.11.0 keeps in chrome.storage.local (test/fixtures/stored-v3.js)
 * @returns {Promise<() => ReturnType<typeof startExtension>>} starts the new build as if it had just been installed, as often as wanted
 */
export async function leaveBehind(folder, stored) {
  // Chrome makes the id of an extension, and so its storage, from the folder: the new build takes the place of the old one.
  const extension = path.join(folder, 'extension');
  const left = path.join(folder, 'left behind');
  fs.mkdirSync(extension);
  fs.writeFileSync(path.join(extension, 'background.js'), '');
  fs.writeFileSync(path.join(extension, 'manifest.json'), JSON.stringify(STORAGE_ONLY));
  const older = await startExtension({ extension, profile: left });
  await older.worker.evaluate((values) => chrome.storage.local.set(values), stored);
  await older.stop({ keepProfile: true });

  fs.rmSync(extension, { recursive: true });
  fs.cpSync(NEWER, extension, { recursive: true });
  return async () => {
    const profile = path.join(folder, 'profile');
    fs.rmSync(profile, { recursive: true, force: true });
    fs.cpSync(left, profile, { recursive: true });
    const newer = await startExtension({ extension, profile });
    // Chrome takes a moment to replace the old worker, and a page opened before that would wait for the old one.
    await expect.poll(() => newer.worker.evaluate(() => self.serviceWorker.state)).toBe('activated');
    return newer;
  };
}
