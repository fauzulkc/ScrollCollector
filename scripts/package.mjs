/**
 * Makes the file for the store, releases/scrollcollector-<version>.zip, from dist/ext. `npm run package` builds and
 * checks that folder first. The same sources and the same version of Node.js give the same file, byte by byte.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { megabytes, readFolder, ROOT, sha256, zip } from './build.mjs';
import { problemsOf, readCheckout } from './check-release.mjs';

/**
 * @param {import('./build.mjs').Files} files   a built extension
 * @param {import('./check-release.mjs').Checkout} checkout
 * @returns {Promise<Buffer>} the zip. Fails when the files are not exactly what may be released
 */
export async function packageOf(files, checkout) {
  const problems = await problemsOf(files, checkout);
  if (problems.length) throw new Error(`Nothing was packaged.\n- ${problems.join('\n- ')}`);
  return zip(files);
}

if (import.meta.main) {
  const checkout = await readCheckout();
  const archive = await packageOf(await readFolder(path.join(ROOT, 'dist/ext')), checkout);
  const file = `releases/scrollcollector-${checkout.version}.zip`;
  await fs.mkdir(path.join(ROOT, 'releases'), { recursive: true });
  await fs.writeFile(path.join(ROOT, file), archive);
  console.log(`${file}: ${megabytes(archive.length)}, sha256 ${sha256(archive)}`);
}
