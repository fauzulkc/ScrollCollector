/**
 * Makes the extension from the sources. `npm run build` writes it to dist/ext, the folder for "Load unpacked";
 * `npm run build -- dist/other` writes it somewhere else. The same sources always give the same bytes.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';
import { MODEL } from '../lib/engine/model.js';
import { manifestOf } from './manifest.mjs';

/** @typedef {Map<string, Buffer>} Files   a built extension: its files by their path in the package */
/** @typedef {{ name: string, version: string, licenceText: string }} Part   somebody else's work that is bundled, and the file with its licence */

export const ROOT = path.resolve(import.meta.dirname, '..');

/** Files that are shipped as they are: the path in the package, and where it comes from. */
const COPIED = Object.freeze({
  'panel.html': 'panel/panel.html',
  'lib/engine/encoder.wasm': 'lib/engine/encoder.wasm',
  'icons/icon-16.png': 'icons/icon-16.png',
  'icons/icon-48.png': 'icons/icon-48.png',
  'icons/icon-128.png': 'icons/icon-128.png',
  LICENSE: 'LICENSE',
  'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
  [`licenses/${MODEL.license}.txt`]: `third_party/licenses/${MODEL.license}.txt`
});

/** @param {string} file @returns {Promise<any>} */
export const readJson = async (file) => JSON.parse(await fs.readFile(path.resolve(ROOT, file), 'utf8'));

/** @returns {Promise<{ files: Files, parts: Part[] }>} */
export async function makeExtension() {
  const manifest = manifestOf(await readJson('package.json'));
  const common = /** @type {const} */ ({ bundle: true, target: 'chrome120', outdir: ROOT, absWorkingDir: ROOT, legalComments: 'none', logLevel: 'warning', write: false, metafile: true });
  const bundles = await Promise.all([
    build({ ...common, format: 'esm', entryPoints: { [path.parse(manifest.background.service_worker).name]: 'worker/main.js', panel: 'panel/main.jsx' }, jsx: 'automatic', jsxImportSource: 'preact' }),
    build({ ...common, format: 'iife', entryPoints: { content: 'content/main.js', 'linkedin-page': 'content/linkedin-page.js', 'linkedin-name': 'content/linkedin-name.js' } }),
    build({ ...common, entryPoints: { panel: 'panel/panel.css' } })
  ]);
  /** @type {Files} */
  const files = new Map();
  files.set(MODEL.file, await readModel());
  files.set('manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
  for (const { path: file, contents } of bundles.flatMap(({ outputFiles }) => outputFiles)) files.set(path.relative(ROOT, file), Buffer.from(contents));
  for (const [name, source] of Object.entries(COPIED)) files.set(name, await fs.readFile(path.join(ROOT, source)));

  /** @type {Part[]} */
  const parts = [{ name: MODEL.repository, version: MODEL.revision, licenceText: `licenses/${MODEL.license}.txt` }];
  for (const name of packagesIn(bundles.flatMap(({ metafile }) => Object.keys(metafile.inputs)))) {
    const { version, license } = await readJson(`node_modules/${name}/package.json`);
    const licenceText = `licenses/${name.replace('/', '-')}-${license}.txt`;
    files.set(licenceText, await fs.readFile(path.join(ROOT, 'node_modules', name, 'LICENSE')));
    parts.push({ name, version, licenceText });
  }
  return { files, parts };
}

/** The packed model, which is not in the repository. */
async function readModel() {
  const model = await fs.readFile(path.join(ROOT, MODEL.file)).catch(() => {
    throw new Error(`${MODEL.file} is missing. Run \`npm run model\` first.`);
  });
  if (sha256(model) !== MODEL.sha256) throw new Error(`${MODEL.file} is not the model of lib/engine/model.js. Run \`npm run model\`.`);
  return model;
}

/** @param {string[]} sources   files that went into the bundles @returns {Set<string>} the packages they belong to */
const packagesIn = (sources) => new Set(sources.flatMap((source) => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source)?.[1] ?? []));

/** @param {Uint8Array} bytes */
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** @param {number} bytes */
export const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

/** @param {Files} files */
export const sizeOf = (files) => [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);

/** Replaces everything in the folder. @param {string} folder @param {Files} files */
export async function writeFolder(folder, files) {
  await fs.rm(folder, { recursive: true, force: true });
  for (const [name, bytes] of files) {
    await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await fs.writeFile(path.join(folder, name), bytes);
  }
}

/** @param {string} folder @returns {Promise<Files>} everything in it, hidden files too */
export async function readFolder(folder) {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true }).catch(() => {
    throw new Error(`${folder} is missing. Run \`npm run build\` first.`);
  });
  const names = entries.filter((entry) => !entry.isDirectory()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)));
  return new Map(await Promise.all(names.map(async (name) => /** @type {[string, Buffer]} */ ([name, await fs.readFile(path.join(folder, name))]))));
}

/** 1 January 1980, the first day a zip can name. Every file has it, so that the same files give the same zip. */
const ZIP_DATE = 0x0021;
const ZIP_VERSION = 20;
const ZIP_MADE_ON_UNIX = 3 << 8;
const ZIP_NAMES_ARE_UTF8 = 0x0800;
const ZIP_DEFLATED = 8;
const ZIP_READABLE_FILE = 0o100644 * 0x10000;

/** @param {Files} files @returns {Buffer} the files as a zip, sorted by name */
export function zip(files) {
  /** @type {Buffer[][]} */
  const [contents, directory] = [[], []];
  let at = 0;
  for (const [name, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const packed = deflateRawSync(bytes, { level: 9 });
    const about = Buffer.concat([numbers(2, ZIP_VERSION, ZIP_NAMES_ARE_UTF8, ZIP_DEFLATED, 0, ZIP_DATE), numbers(4, crc32(bytes), packed.length, bytes.length), numbers(2, Buffer.byteLength(name), 0)]);
    const entry = [numbers(4, 0x04034b50), about, Buffer.from(name), packed];
    directory.push(numbers(4, 0x02014b50), numbers(2, ZIP_MADE_ON_UNIX | ZIP_VERSION), about, numbers(2, 0, 0, 0), numbers(4, ZIP_READABLE_FILE, at), Buffer.from(name));
    contents.push(...entry);
    at += entry.reduce((sum, { length }) => sum + length, 0);
  }
  const directoryBytes = directory.reduce((sum, { length }) => sum + length, 0);
  return Buffer.concat([...contents, ...directory, numbers(4, 0x06054b50), numbers(2, 0, 0, files.size, files.size), numbers(4, directoryBytes, at), numbers(2, 0)]);
}

/** @param {2|4} size   bytes of each, lowest first @param {...number} values */
function numbers(size, ...values) {
  const buffer = Buffer.alloc(size * values.length);
  values.forEach((value, i) => buffer.writeUIntLE(value, i * size, size));
  return buffer;
}

if (import.meta.main) {
  const folder = path.resolve(ROOT, process.argv[2] ?? 'dist/ext');
  if (path.relative(path.join(ROOT, 'dist'), folder).startsWith('..')) throw new Error('Build into a folder below dist/.');
  const { files } = await makeExtension();
  await writeFolder(folder, files);
  console.log(`${path.relative(ROOT, folder)}: ${megabytes(sizeOf(files))}`);
}
