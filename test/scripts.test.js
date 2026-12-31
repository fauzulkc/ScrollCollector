import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MODEL } from '../lib/engine/model.js';
import { ROOT, zip } from '../scripts/build.mjs';
import { auditProblems, dateProblems, problemsOf, readCheckout } from '../scripts/check-release.mjs';
import { commitOf, packageOf } from '../scripts/package.mjs';

/** @typedef {import('../scripts/build.mjs').Files} Files */
/** @typedef {import('../scripts/check-release.mjs').Checkout} Checkout */

/** What this checkout builds, with a short model, notices that are complete, and a privacy policy that has its date. @type {Checkout} */
let checkout;
/** The privacy policy as it is. */
let policy = '';
/** The file of the worker. */
let worker = '';

beforeAll(async () => {
  checkout = await readCheckout();
  worker = JSON.parse(String(checkout.files.get('manifest.json'))).background.service_worker;
  checkout.files.set(MODEL.file, Buffer.from('a short stand-in for the model'));
  checkout.files.set('THIRD_PARTY_NOTICES.md', Buffer.from(checkout.parts.map(({ name, version, licenceText }) => `| ${name} | ${version} | ${licenceText} |\n`).join('')));
  ({ policy } = checkout);
  checkout.policy = dated('28 December 2026');
});

/** The privacy policy after somebody wrote its line "Last updated" anew. @param {string} line */
const withLine = (line) => policy.replace(/^_Last updated: .*_$/m, line);
/** @param {string} day */
const dated = (day) => withLine(`_Last updated: ${day}_`);

/** The built files after a change. @param {(files: Files) => unknown} change @returns {Files} */
function changed(change) {
  const files = new Map(checkout.files);
  change(files);
  return files;
}

/** The built files with something added at the end of one. @param {string} name @param {string} text */
const added = (name, text) => changed((files) => files.set(name, Buffer.concat([/** @type {Buffer} */ (files.get(name)), Buffer.from(text)])));

/** What the check says when the sources themselves build these files. @param {Files} files */
const problemsOfBuild = (files) => problemsOf(files, { ...checkout, files });

describe('the release check', () => {
  it('accepts what this checkout builds', async () => {
    expect(await problemsOf(checkout.files, checkout)).toEqual([]);
    expect(worker, 'Chrome can go on running an old worker with the same name').toBe(`worker-${checkout.version}.js`);
  });

  it.each([
    ['another model', () => changed((files) => files.set(MODEL.file, Buffer.from('another model'))), /^models\/leaf-mt\.bin is not what this checkout builds: its sha256 is/],
    ['another encoder', () => added('lib/engine/encoder.wasm', '0'), /^lib\/engine\/encoder\.wasm is not what this checkout builds/],
    ['another manifest', () => added('manifest.json', ' '), /^manifest\.json is not what this checkout builds/],
    ['a script that was added by hand', () => added('panel.html', '<script src="https://cdn.example.com/x.js"></script>'), /^panel\.html is not what this checkout builds/],
    ['a file nobody expects', () => changed((files) => files.set('notes.txt', Buffer.from('hello'))), /^notes\.txt does not belong to the extension/],
    ['a missing file', () => changed((files) => files.delete('icons/icon-48.png')), /^icons\/icon-48\.png is missing/],
    ['a missing licence text', () => changed((files) => files.delete('licenses/preact-MIT.txt')), /^licenses\/preact-MIT\.txt is missing/]
  ])('finds %s in the folder', async (_, build, problem) => {
    expect(await problemsOf(build(), checkout)).toEqual([expect.stringMatching(problem)]);
  });

  it.each([
    ['a script from another address', () => added('panel.html', '<script src="https://cdn.example.com/x.js"></script>'), /^panel\.html loads https:\/\/cdn\.example\.com\/x\.js, which is not in the package/],
    ['a module from another address', () => added('panel.js', 'import "https://cdn.example.com/x.js";'), /^panel\.js loads https:\/\/cdn\.example\.com\/x\.js, which is not in the package/],
    ['a style from another address', () => added('panel.css', 'a { background: url(https://cdn.example.com/x.png); }'), /^panel\.css loads https:\/\/cdn\.example\.com\/x\.png/],
    ['import() of an address', () => added(worker, 'import(self.address);'), /^worker-[\d.]+\.js uses import\(\)/],
    ['eval', () => added('content.js', 'eval("1");'), /^content\.js uses eval/],
    ['new Function', () => added(worker, 'new Function("return 1")();'), /^worker-[\d.]+\.js uses Function\(\)/],
    ['a socket', () => added(worker, 'new WebSocket(self.address);'), /^worker-[\d.]+\.js uses a way to the network other than fetch/]
  ])('finds %s in the code', async (_, build, problem) => {
    expect(await problemsOfBuild(build())).toContainEqual(expect.stringMatching(problem));
  });

  it.each([
    'https://collect.invalid/posts', 'https://github.com.collect.invalid', 'https://github.com@collect.invalid', 'wss://[2001:db8::1]/posts', 'https://${hosts[0]}/posts'
  ])('finds %s, which nobody expects', async (address) => {
    expect(await problemsOfBuild(added(worker, `fetch(\`${address}\`);`))).toEqual([expect.stringMatching(/^worker-[\d.]+\.js contains the address/)]);
  });

  it('knows the addresses that belong there', async () => {
    const code = 'self.known = [`https://www.youtube.com${path}`, `https://*.${host}/*`, "Addresses start with https://, like https://example.com/a-post."];';
    expect(await problemsOfBuild(added(worker, code))).toEqual([]);
  });

  it('does not mistake a comment for code', async () => {
    expect(await problemsOfBuild(added(worker, '\n// never eval("1") or import("https://example.com/x.js")\n'))).toEqual([]);
  });

  it('wants a line in the notices for everything that is bundled', async () => {
    const notices = `${MODEL.repository} ${MODEL.revision} licenses/Apache-2.0.txt\npreact 1.0.0 licenses/preact-MIT.txt`;
    expect(await problemsOfBuild(changed((files) => files.set('THIRD_PARTY_NOTICES.md', Buffer.from(notices))))).toEqual([expect.stringMatching(/^THIRD_PARTY_NOTICES\.md has no line with preact, 11\./)]);
  });

  it('wants one version everywhere, and one that Chrome accepts', async () => {
    expect(await problemsOf(checkout.files, { ...checkout, lockVersions: [checkout.version, '0.11.0'] })).toEqual([expect.stringMatching(/package-lock\.json .*0\.11\.0/)]);
    expect(await problemsOf(checkout.files, { ...checkout, version: '1.0.0-beta', lockVersions: ['1.0.0-beta'] })).toEqual([expect.stringMatching(/^Chrome does not accept the version 1\.0\.0-beta/)]);
  });

  it('wants shipped packages without known weaknesses, and an answer from npm', () => {
    expect(auditProblems({ metadata: { vulnerabilities: { total: 0 } } })).toEqual([]);
    expect(auditProblems({ metadata: { vulnerabilities: { total: 3 } } })).toEqual([expect.stringMatching(/^The shipped packages have 3 known weaknesses/)]);
    expect(auditProblems({ message: 'request to https://registry.npmjs.org failed' })).toEqual([expect.stringMatching(/^npm could not say .* request to https:\/\/registry\.npmjs\.org failed$/)]);
  });

  it.each(['28 December 2026', 'December 28, 2026', '2026-12-28'])('accepts a privacy policy of %s', (day) => {
    expect(dateProblems({ ...checkout, policy: dated(day) })).toEqual([]);
  });

  it.each([
    'Last updated: 28 December 2026', '**Last updated:** 28 December 2026', '*Last updated: 28 December 2026*', ' _Last updated: 28 December 2026_  ', '_Last updated: 28 December 2026_\r'
  ])('accepts the line %j too', (line) => {
    expect(dateProblems({ ...checkout, policy: withLine(line) })).toEqual([]);
  });

  it.each([
    '[date of publishing]', '', 'soon', '[date of publishing, 2026]', '[DD Month 2026]', '2026', '99999', 'TODO before 0.12.0 (issue 1234)', '31 February 2026', '03/04/2026', 'Invalid Date'
  ])('refuses a privacy policy with “%s” for its date, and shows how to write one', (day) => {
    const problem = expect.stringMatching(/^docs\/PRIVACY\.md needs a date: .* _Last updated: 28 December 2026_$/);
    expect(dateProblems({ ...checkout, policy: dated(day) })).toEqual([problem]);
    expect(dateProblems({ ...checkout, policy: withLine('') }), 'the line is gone').toEqual([problem]);
  });

  it('knows the limits of the store', async () => {
    const manifest = { name: 'n'.repeat(76), description: 'd'.repeat(133), icons: { 16: 'icons/other.png' } };
    expect(await problemsOfBuild(changed((files) => files.set('manifest.json', Buffer.from(JSON.stringify(manifest)))))).toEqual([
      'manifest.json names icons/other.png, which is not in the package.',
      'The name has 76 characters; the store allows 75.',
      'The description has 133 characters; the store allows 132.'
    ]);
  });

  // Packing 24 MB can take some seconds on a computer that is busy.
  it('wants a package that is not larger than promised', { timeout: 30_000 }, async () => {
    expect(await problemsOfBuild(changed((files) => files.set(MODEL.file, randomBytes(24_000_000))))).toEqual([expect.stringMatching(/^The package has 24\.\d MB; it may have 24\.0 MB/)]);
  });
});

describe('the packager', () => {
  it.each(['notes.private.md', '.env', '.cache/readings.json', 'worker.js.map', 'test/view.test.js', 'start.spec.js', 'eval/sets/dev/posts.jsonl'])('refuses %s, even if the build lists it', async (name) => {
    const files = changed((all) => all.set(name, Buffer.from('x')));
    await expect(packageOf(files, checkout)).rejects.toThrow(`${name} does not belong to the extension`);
    await expect(packageOf(files, { ...checkout, files })).rejects.toThrow(`${name} must never be released`);
  });

  it('puts exactly the built files into the zip', async () => {
    expect(unzipped(await packageOf(checkout.files, checkout))).toEqual(new Map([...checkout.files].sort(([a], [b]) => (a < b ? -1 : 1))));
  });

  it('gives the same bytes for the same files, whatever their order', () => {
    expect(zip(new Map([...checkout.files].reverse())).equals(zip(checkout.files))).toBe(true);
  });

  it('wants a privacy policy with a date', async () => {
    await expect(packageOf(checkout.files, { ...checkout, policy: dated('[date of publishing]') })).rejects.toThrow('docs/PRIVACY.md needs a date');
  });

  describe('names the commit it packs', () => {
    let folder = '';
    /** @param {...string} words */
    const git = (...words) => execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', '-c', 'commit.gpgsign=false', ...words], { cwd: folder, encoding: 'utf8', stdio: 'pipe' }).trim();
    /** @param {string} name @param {string} text */
    const write = (name, text) => {
      fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
      fs.writeFileSync(path.join(folder, name), text);
    };

    beforeEach(() => {
      folder = fs.mkdtempSync(path.join(os.tmpdir(), 'scrollcollector-commit-'));
      git('init', '--quiet');
      write('panel.js', 'one');
      write('.gitignore', 'dist/\n');
      git('add', '.');
      git('commit', '--quiet', '--message', 'first');
      write('dist/ext/panel.js', 'git does not look at this');
    });
    afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

    it('when nothing has changed since', async () => {
      expect(await commitOf(folder)).toBe(git('rev-parse', 'HEAD'));
    });

    it.each(/** @type {[string, () => unknown, string][]} */ ([
      ['a changed file', () => write('panel.js', 'two'), 'panel.js'],
      ['a change that is only staged', () => [write('panel.js', 'two'), git('add', '.')], 'panel.js'],
      ['a new file', () => write('panel/notes.js', ''), 'panel/'],
      ['a new file that git was told not to mention', () => [git('config', 'status.showUntrackedFiles', 'no'), write('notes.js', '')], 'notes.js'],
      ['a deleted file', () => fs.rmSync(path.join(folder, 'panel.js')), 'panel.js']
    ]))('and refuses %s', async (_, change, name) => {
      change();
      await expect(commitOf(folder)).rejects.toThrow(new RegExp(`^Nothing was packaged\\. .*in no commit[^]*${name}`));
    });

    it('and has the files of that commit, also where git writes the line ends of Windows', async () => {
      fs.copyFileSync(path.join(ROOT, '.gitattributes'), path.join(folder, '.gitattributes'));
      write('LICENSE', 'one\ntwo\n');
      git('add', '.');
      git('commit', '--quiet', '--message', 'second');
      git('config', 'core.autocrlf', 'true');
      fs.rmSync(path.join(folder, 'LICENSE'));
      git('checkout', '--', 'LICENSE');
      expect(fs.readFileSync(path.join(folder, 'LICENSE'), 'utf8')).toBe('one\ntwo\n');
      write('LICENSE', 'one\r\ntwo\r\n');
      git('add', '.');
      await expect(commitOf(folder), 'other line ends are a change').rejects.toThrow(/in no commit[^]*LICENSE/);
    });

    it('and refuses a folder whose commit nobody can know', async () => {
      const unknown = /^Nothing was packaged\. .*from which commit/;
      await expect(commitOf(path.join(folder, 'dist')), 'the repository around it is another one').rejects.toThrow(unknown);
      fs.rmSync(path.join(folder, '.git'), { recursive: true });
      await expect(commitOf(folder), 'no repository, like the sources from a zip').rejects.toThrow(unknown);
      git('init', '--quiet');
      await expect(commitOf(folder), 'no commit yet').rejects.toThrow(unknown);
    });
  });
});

/** Reads a zip the way every other program does: from the directory at its end. @param {Buffer} archive @returns {Files} */
function unzipped(archive) {
  const end = archive.length - 22;
  expect(archive.readUInt32LE(end)).toBe(0x06054b50);
  const files = new Map();
  let at = archive.readUInt32LE(end + 16);
  for (let i = 0; i < archive.readUInt16LE(end + 10); i++) {
    const [checksum, packedBytes, bytes] = [16, 20, 24].map((field) => archive.readUInt32LE(at + field));
    const nameBytes = archive.readUInt16LE(at + 28);
    const name = archive.toString('utf8', at + 46, at + 46 + nameBytes);
    const entry = archive.readUInt32LE(at + 42);
    const from = entry + 30 + archive.readUInt16LE(entry + 26) + archive.readUInt16LE(entry + 28);
    const content = inflateRawSync(archive.subarray(from, from + packedBytes));
    expect([content.length, crc32(content)]).toEqual([bytes, checksum]);
    files.set(name, content);
    at += 46 + nameBytes;
  }
  return files;
}
