/**
 * Makes the file for the store, releases/scrollcollector-<version>.zip, from dist/ext. `npm run package` builds and
 * checks that folder first. The same commit and the same version of Node.js give the same file, byte by byte.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { megabytes, readFolder, ROOT, sha256, zip } from './build.mjs';
import { dateProblems, problemsOf, readCheckout } from './check-release.mjs';

/**
 * The commit a folder is at. Fails when a package from there could not be traced to it: something in the folder is in
 * no commit, or git does not know the folder.
 * @param {string} folder   the top of a git repository
 * @returns {Promise<string>}
 */
export async function commitOf(folder) {
  /** @param {...string} question */
  const git = async (...question) => (await promisify(execFile)('git', question, { cwd: folder })).stdout.trimEnd();
  const wayToTheTop = await git('rev-parse', '--show-cdup').catch(() => 'no repository');
  const commit = wayToTheTop ? '' : await git('rev-parse', '--verify', 'HEAD').catch(() => '');
  if (!commit) throw new Error(`Nothing was packaged. Nobody could say later from which commit it is: ${folder} is not a git repository with a commit.`);
  const changes = await git('status', '--porcelain', '--untracked-files=normal');
  if (changes) throw new Error(`Nothing was packaged. This is in no commit:\n${changes}\nCommit it first, or pack in a fresh clone.`);
  return commit;
}

/**
 * @param {import('./build.mjs').Files} files   a built extension
 * @param {import('./check-release.mjs').Checkout} checkout
 * @returns {Promise<Buffer>} the zip. Fails when the files are not exactly what may be released
 */
export async function packageOf(files, checkout) {
  const problems = [...(await problemsOf(files, checkout)), ...dateProblems(checkout)];
  if (problems.length) throw new Error(`Nothing was packaged.\n- ${problems.join('\n- ')}`);
  return zip(files);
}

if (import.meta.main) {
  const commit = await commitOf(ROOT).catch((refusal) => {
    console.error(refusal.message);
    process.exit(1);
  });
  const checkout = await readCheckout();
  const archive = await packageOf(await readFolder(path.join(ROOT, 'dist/ext')), checkout);
  const file = `releases/scrollcollector-${checkout.version}.zip`;
  await fs.mkdir(path.join(ROOT, 'releases'), { recursive: true });
  await fs.writeFile(path.join(ROOT, file), archive);
  console.log(`${file}: ${megabytes(archive.length)}, sha256 ${sha256(archive)}, from commit ${commit}`);
}
