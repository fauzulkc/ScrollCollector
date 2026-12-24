/**
 * Builds the extension into dist/ext: `npm run build`. Load that folder with "Load unpacked".
 * `npm run build -- dist/other` builds it somewhere else.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { MODEL } from '../lib/engine/model.js';
import { manifestOf } from './manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.argv[2] ?? 'dist/ext');
if (path.relative(path.join(ROOT, 'dist'), OUT).startsWith('..')) throw new Error('Build into a folder below dist/.');
const at = (/** @type {string} */ file) => path.join(ROOT, file);

const model = await fs.readFile(at(MODEL.file)).catch(() => {
  throw new Error(`${MODEL.file} is missing. Run \`npm run model\` first.`);
});
if (crypto.createHash('sha256').update(model).digest('hex') !== MODEL.sha256) throw new Error(`${MODEL.file} is not the model of lib/engine/model.js. Run \`npm run model\`.`);

await fs.rm(OUT, { recursive: true, force: true });
const common = /** @type {const} */ ({ bundle: true, target: 'chrome120', outdir: OUT, absWorkingDir: ROOT, legalComments: 'none', logLevel: 'warning' });
await Promise.all([
  build({ ...common, format: 'esm', entryPoints: { worker: 'worker/main.js', panel: 'panel/main.jsx' }, jsx: 'automatic', jsxImportSource: 'preact' }),
  build({ ...common, format: 'iife', entryPoints: { content: 'content/main.js', 'linkedin-bridge': 'content/linkedin-bridge.js' } }),
  build({ ...common, entryPoints: { panel: 'panel/panel.css' } }),
  ...['panel/panel.html:panel.html', 'lib/engine/encoder.wasm', MODEL.file, 'icons/icon-16.png', 'icons/icon-48.png', 'icons/icon-128.png', 'LICENSE', 'THIRD_PARTY_NOTICES.md'].map(async (entry) => {
    const [from, to = from] = entry.split(':');
    await fs.mkdir(path.dirname(path.join(OUT, to)), { recursive: true });
    await fs.copyFile(at(from), path.join(OUT, to));
  })
]);
await fs.writeFile(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifestOf(JSON.parse(await fs.readFile(at('package.json'), 'utf8'))), null, 2)}\n`);

let bytes = 0;
for (const entry of await fs.readdir(OUT, { recursive: true, withFileTypes: true })) if (entry.isFile()) bytes += (await fs.stat(path.join(entry.parentPath, entry.name))).size;
console.log(`${path.relative(ROOT, OUT)}: ${(bytes / 1e6).toFixed(1)} MB`);
