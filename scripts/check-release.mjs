/**
 * Checks a built extension before a release: `npm run release:check` looks at dist/ext, `npm run release:check --
 * <folder>` at another one. The folder must hold exactly what this checkout builds, and that must be fit for people
 * and for the store. Every problem is one sentence.
 *
 * `--undated` accepts a privacy policy without a date. GitHub checks every push that way, because the date is only
 * written on the day of a release; the packager never accepts it.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { build } from 'esbuild';
import { CLOUD_PROVIDERS, defaultSettings } from '../lib/settings/settings.js';
import { DEFAULT_SITES, isWithin } from '../lib/sites.js';
import { keyPage } from '../panel/settings/opinion-words.js';
import { makeExtension, megabytes, readFolder, readJson, ROOT, sha256, sizeOf, zip } from './build.mjs';

/** @typedef {import('./build.mjs').Files} Files */
/** @typedef {Awaited<ReturnType<typeof readCheckout>>} Checkout */

/** The most a person should have to download (docs/ARCHITECTURE.md, section 2). */
export const LARGEST_PACKAGE = 24e6;
/** What the Chrome Web Store accepts, in characters. */
const LONGEST_NAME = 75;
const LONGEST_DESCRIPTION = 132;
const CHROME_VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;

/** Private notes, hidden files, source maps, tests and judged posts. */
const NOT_FOR_RELEASE = /\.private\.|(^|\/)\.|\.map$|(^|\/)(test|eval)\/|\.(test|spec)\./;

/** Code that was not in the package when it was checked, or a way to the network that nobody would look for. */
const FORBIDDEN_CODE = /** @type {[RegExp, string][]} */ ([
  [/\beval\b/, 'eval'],
  [/\bFunction\s*\(/, 'Function(), which turns text into code'],
  [/\bimport\s*\(/, 'import() of something that is not bundled'],
  [/\bimportScripts\b/, 'importScripts()'],
  [/\b(XMLHttpRequest|WebSocket|WebTransport|EventSource|RTCPeerConnection|sendBeacon)\b/, 'a way to the network other than fetch()']
]);

/**
 * The hosts an address in the code may have: the sites that are read and their picture servers, the cloud services a
 * person can switch on and the pages where those give out keys, this computer, the text of the licence, the example in
 * a message, and the names of XML formats, which are never opened.
 */
const KNOWN_HOSTS = [
  ...DEFAULT_SITES.flatMap(({ pages, images }) => [...pages, ...images]),
  ...CLOUD_PROVIDERS.flatMap((provider) => [defaultSettings().secondOpinion[provider].address, keyPage(provider)]),
  'http://localhost', 'http://127.0.0.1', 'https://polyformproject.org', 'https://example.com', 'http://www.w3.org'
].map((address) => address.split('/')[2].replace(/^\*\./, ''));
/** An address and its host: a name, `*` or `${…}`. The bare "https://" of a sentence is none. */
const ADDRESS = /\b(?:https?|wss?|ftp):\/\/(?:\*\.)?(\*|\$\{[^}]*\}|[\w[][\w.@-]*)/g;
/** Every website, or one the person named: `https://*` and `https://${host}`. */
const CHOSEN_BY_THE_PERSON = /^(\*|\$\{\w+\})$/;

const POLICY = 'docs/PRIVACY.md';
/** What stands behind “Last updated:”, whether the line is in italics, in bold or plain. */
const POLICY_DAY = /^[\s*_]*Last updated:(.*)$/m;

/** What this checkout builds, which version its files name, and its privacy policy. */
export async function readCheckout() {
  const [{ version }, lock, policy] = await Promise.all([readJson('package.json'), readJson('package-lock.json'), fs.readFile(path.join(ROOT, POLICY), 'utf8')]);
  return { ...(await makeExtension()), version, lockVersions: [lock.version, lock.packages[''].version], policy };
}

/**
 * Everything that can be seen without the internet.
 * @param {Files} files   a built extension
 * @param {Checkout} checkout
 * @returns {Promise<string[]>} none: it can be released
 */
export async function problemsOf(files, checkout) {
  const code = [...checkout.files].filter(([name]) => /\.(js|css)$/.test(name));
  const packed = zip(checkout.files).length;
  return [
    ...differences(files, checkout.files),
    ...[...checkout.files.keys()].filter((name) => NOT_FOR_RELEASE.test(name)).map((name) => `${name} must never be released.`),
    ...(await Promise.all(code.map(([name, text]) => codeProblems(name, String(text))))).flat(),
    ...pageProblems(checkout.files),
    ...manifestProblems(checkout),
    ...noticeProblems(checkout),
    ...(packed > LARGEST_PACKAGE ? [`The package has ${megabytes(packed)}; it may have ${megabytes(LARGEST_PACKAGE)}.`] : [])
  ];
}

/** @param {Files} files @param {Files} expected */
function differences(files, expected) {
  const problems = [];
  for (const [name, bytes] of files) {
    const wanted = expected.get(name);
    if (!wanted) problems.push(`${name} does not belong to the extension.`);
    else if (!wanted.equals(bytes)) problems.push(`${name} is not what this checkout builds: its sha256 is ${sha256(bytes)}, expected ${sha256(wanted)}.`);
  }
  for (const name of expected.keys()) if (!files.has(name)) problems.push(`${name} is missing.`);
  return problems;
}

/** @param {string} name @param {string} text @returns {Promise<string[]>} */
async function codeProblems(name, text) {
  // esbuild lists what a file loads and leaves the comments out, where any word may stand.
  const { metafile, outputFiles } = await build({
    stdin: { contents: text, loader: name.endsWith('.css') ? 'css' : 'js' }, bundle: true, external: ['*'], format: 'esm', treeShaking: false,
    minifyWhitespace: true, legalComments: 'none', write: false, metafile: true, logLevel: 'silent'
  });
  const code = outputFiles[0].text;
  const loaded = metafile.inputs['<stdin>'].imports.map((entry) => entry.path);
  const unknown = [...code.matchAll(ADDRESS)].filter(([, host]) => !CHOSEN_BY_THE_PERSON.test(host) && !KNOWN_HOSTS.some((known) => isWithin(host, known)));
  return [
    ...loaded.map((address) => `${name} loads ${address}, which is not in the package.`),
    ...FORBIDDEN_CODE.filter(([pattern]) => pattern.test(code)).map(([, what]) => `${name} uses ${what}.`),
    ...new Set(unknown.map(([address]) => `${name} contains the address ${address}. If it belongs there, add its host to KNOWN_HOSTS in scripts/check-release.mjs.`))
  ];
}

/** Scripts and styles of the panel must come from the package. @param {Files} files */
function pageProblems(files) {
  const loaded = [...String(files.get('panel.html')).matchAll(/\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)].map(([, address]) => address);
  return loaded.filter((address) => !files.has(address)).map((address) => `panel.html loads ${address}, which is not in the package.`);
}

/** @param {Checkout} checkout */
function manifestProblems({ files, version, lockVersions }) {
  const manifest = String(files.get('manifest.json'));
  const { name, description } = JSON.parse(manifest);
  const named = [...manifest.matchAll(/"([\w./-]+\.(?:js|html|png))"/g)].map(([, file]) => file);
  return [
    ...named.filter((file) => !files.has(file)).map((file) => `manifest.json names ${file}, which is not in the package.`),
    ...(CHROME_VERSION.test(version) ? [] : [`Chrome does not accept the version ${version}: it must be one to four numbers with dots between them.`]),
    ...(lockVersions.every((other) => other === version) ? [] : [`package.json says version ${version}, package-lock.json ${lockVersions.join(' and ')}. Run npm install.`]),
    ...(name.length > LONGEST_NAME ? [`The name has ${name.length} characters; the store allows ${LONGEST_NAME}.`] : []),
    ...(description.length > LONGEST_DESCRIPTION ? [`The description has ${description.length} characters; the store allows ${LONGEST_DESCRIPTION}.`] : [])
  ];
}

/** Whatever is bundled is named with its version and its licence. @param {Checkout} checkout */
function noticeProblems({ files, parts }) {
  const lines = String(files.get('THIRD_PARTY_NOTICES.md')).split('\n');
  return parts
    .filter(({ name, version, licenceText }) => !lines.some((line) => [name, version, licenceText].every((words) => line.includes(words))))
    .map(({ name, version, licenceText }) => `THIRD_PARTY_NOTICES.md has no line with ${name}, ${version} and ${licenceText}.`);
}

/** The owner reads the privacy policy before a release and dates it then. @param {Checkout} checkout @returns {string[]} */
export function dateProblems({ policy }) {
  const written = (POLICY_DAY.exec(policy)?.[1] ?? '').replace(/[*_]/g, '').trim();
  const day = new Date(`${written} 12:00`);
  if (!Number.isNaN(day.getTime()) && waysToWrite(day).includes(written)) return [];
  return [`${POLICY} needs a date: when its words are approved, its line “Last updated” must read like this: _Last updated: 28 December 2026_`];
}

/** A day the way everybody reads it: 28 December 2026, December 28, 2026 or 2026-12-28. Who reads 03/04/2026 may think of April or of March. @param {Date} day */
const waysToWrite = (day) => [day.toLocaleDateString('en-GB', { dateStyle: 'long' }), day.toLocaleDateString('en-US', { dateStyle: 'long' }), day.toLocaleDateString('sv-SE')];

/** Asks npm for known weaknesses of the packages that are shipped. Needs the internet. */
async function audit() {
  // npm ends with an error when it finds something; its answer is the same either way.
  const { stdout } = await promisify(execFile)('npm', ['audit', '--omit=dev', '--json'], { cwd: ROOT }).catch((error) => error);
  return JSON.parse(stdout);
}

/** @param {{ metadata?: { vulnerabilities: { total: number } }, message?: string }} answer   of npm; the message is there when it could not find out */
export function auditProblems({ metadata, message }) {
  if (!metadata) return [`npm could not say whether the shipped packages have known weaknesses: ${message}`];
  const { total } = metadata.vulnerabilities;
  return total ? [`The shipped packages have ${total} known weaknesses: npm audit --omit=dev lists them.`] : [];
}

if (import.meta.main) {
  const { positionals: [folder = 'dist/ext'], values: { undated } } = parseArgs({ allowPositionals: true, options: { undated: { type: 'boolean' } } });
  const files = await readFolder(path.resolve(ROOT, folder));
  const checkout = await readCheckout();
  const problems = [...(await problemsOf(files, checkout)), ...(undated ? [] : dateProblems(checkout)), ...auditProblems(await audit())];
  for (const problem of problems) console.error(`- ${problem}`);
  console.log(problems.length ? `${folder} must not be released.` : `${folder} can be released: ${files.size} files, ${megabytes(sizeOf(files))}.`);
  if (problems.length) process.exitCode = 1;
}
