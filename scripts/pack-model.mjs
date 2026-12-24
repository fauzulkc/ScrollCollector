/**
 * Makes the one model file the extension ships, from the published checkpoint.
 *
 *   npm run model              download it (a pinned revision, every file checked), pack it, describe it in lib/engine/model.js
 *   npm run model -- --check   only check that the packed file is there and is the one lib/engine/model.js describes
 *
 * What it does to the checkpoint:
 *  - every weight matrix becomes 8-bit with one scale per row (lib/engine/encoder.ts explains the arithmetic);
 *  - the vocabulary is appended, so the model is one file;
 *  - a final linear layer from H to M > H numbers is replaced by an H x H one that gives exactly the same
 *    cosine similarities: for the layer W, (Wa).(Wb) = a'(W'W)b, and with W'W = LL' any orthogonal R gives
 *    a'(W'W)b = (RL'a).(RL'b). R is a fixed pseudo-random rotation: it spreads a vector's size evenly over
 *    its numbers, which is what lets one byte per number with one common scale keep the similarities.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MODEL } from '../lib/engine/model.js';
import { megabytes, ROOT, sha256 } from './build.mjs';

/** @typedef {{ shape: number[], data: Float32Array }} Tensor */

const DOWNLOADS = path.join(ROOT, '.cache/models');
const RECORD = path.join(ROOT, 'lib/engine/model.js');
const HEADER_BYTES = 4096;
const DESCRIPTION_AT = 256;

/** The published checkpoint. Another one needs its own lines and topics: fit and compare again (BUILD.md). */
const SOURCE = {
  name: 'LEAF multi-task',
  repository: 'MongoDB/mdbr-leaf-mt',
  revision: '1ed41b22ce166d66c24f88ebfc340e1f03adb20f',
  license: 'Apache-2.0',
  promptPrefix: 'Represent this sentence for searching relevant passages: ',
  file: 'models/leaf-mt.bin',
  maximumTokens: 256,
  files: ['config.json', 'vocab.txt', 'model.safetensors', '2_Dense/model.safetensors']
};
/** What the files of this revision must be; unknown for a revision that was never packed. @type {Readonly<Record<string, string>>} */
const CHECKSUMS = MODEL.revision === SOURCE.revision ? MODEL.sourceFiles : {};

/** A file of the checkpoint. It is downloaded once, and kept only if it is the right one. @param {string} name @returns {Promise<Buffer>} */
async function download(name) {
  const kept = path.join(DOWNLOADS, SOURCE.repository, SOURCE.revision, name);
  const isKept = fs.existsSync(kept);
  const file = isKept ? fs.readFileSync(kept) : await fetchFile(name);
  if (CHECKSUMS[name] && CHECKSUMS[name] !== sha256(file)) {
    throw new Error(`${name} is not the file this project was built with: its sha256 is ${sha256(file)}, expected ${CHECKSUMS[name]}.${isKept ? ` Delete ${kept} and run \`npm run model\` again.` : ''}`);
  }
  if (!isKept) {
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.writeFileSync(kept, file);
  }
  return file;
}

/** @param {string} name */
async function fetchFile(name) {
  const address = `https://huggingface.co/${SOURCE.repository}/resolve/${SOURCE.revision}/${name}`;
  console.log(`downloading ${address}`);
  const response = await fetch(address);
  if (!response.ok) throw new Error(`${address} answered ${response.status}.`);
  return Buffer.from(await response.arrayBuffer());
}

/** @param {Buffer} file   a safetensors file with 32-bit floats */
function readTensors(file) {
  const headerBytes = Number(file.readBigUInt64LE(0));
  const header = JSON.parse(file.subarray(8, 8 + headerBytes).toString('utf8'));
  /** @type {Record<string, Tensor>} */
  const tensors = {};
  for (const [name, info] of Object.entries(header)) {
    if (name === '__metadata__' || info.dtype !== 'F32') continue;
    const [begin, end] = info.data_offsets;
    const bytes = file.subarray(8 + headerBytes + begin, 8 + headerBytes + end);
    tensors[name.replace(/^(bert|model)\./, '')] = { shape: info.shape, data: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
  }
  return tensors;
}

/** Appends arrays to the file at 16-byte boundaries and remembers where they went. */
class Packer {
  constructor() {
    /** @type {Uint8Array[]} */
    this.parts = [];
    this.size = HEADER_BYTES;
  }

  /** @param {ArrayBufferView} array @returns {number} its byte offset in the file */
  put(array) {
    const padding = (16 - (this.size % 16)) % 16;
    if (padding) this.parts.push(new Uint8Array(padding));
    this.size += padding;
    const at = this.size;
    this.parts.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    this.size += array.byteLength;
    return at;
  }

  /** @param {Tensor} matrix @returns {number[]} offsets of weights, scales and row sums */
  putQuantized({ shape: [rows, columns], data }) {
    const weights = new Int8Array(rows * columns);
    const scales = new Float32Array(rows);
    const rowSums = new Float32Array(rows);
    for (let row = 0; row < rows; row++) {
      let largest = 0;
      for (let i = 0; i < columns; i++) largest = Math.max(largest, Math.abs(data[row * columns + i]));
      const scale = largest > 0 ? largest / 127 : 1;
      let sum = 0;
      for (let i = 0; i < columns; i++) {
        const value = Math.max(-127, Math.min(127, Math.round(data[row * columns + i] / scale)));
        weights[row * columns + i] = value;
        sum += value;
      }
      scales[row] = scale;
      rowSums[row] = sum;
    }
    return [this.put(weights), this.put(scales), this.put(rowSums)];
  }
}

/** A repeatable stream of normally distributed numbers (mulberry32 and Box-Muller). @param {number} seed */
function normalNumbers(seed) {
  let state = seed >>> 0;
  const uniform = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

/** A fixed pseudo-random rotation, row by row (Gram-Schmidt, twice for precision). @param {number} size   its dimensions */
function rotation(size) {
  const next = normalNumbers(20261224);
  /** @type {Float64Array[]} */
  const rows = [];
  for (let r = 0; r < size; r++) {
    const row = Float64Array.from({ length: size }, next);
    for (let pass = 0; pass < 2; pass++) {
      for (const other of rows) {
        let along = 0;
        for (let i = 0; i < size; i++) along += row[i] * other[i];
        for (let i = 0; i < size; i++) row[i] -= along * other[i];
      }
    }
    const length = Math.hypot(...row);
    rows.push(row.map((value) => value / length));
  }
  return rows;
}

/**
 * The square replacement of a final linear layer (see the top of this file).
 * @param {Tensor} layer   M x H
 * @returns {Float32Array} H x H
 */
function equivalentProjection({ shape: [outputs, size], data }) {
  const product = Array.from({ length: size }, () => new Float64Array(size));
  for (let output = 0; output < outputs; output++) {
    for (let i = 0; i < size; i++) {
      const value = data[output * size + i];
      for (let j = 0; j <= i; j++) product[i][j] += value * data[output * size + j];
    }
  }
  const lower = Array.from({ length: size }, () => new Float64Array(size));
  for (let i = 0; i < size; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = product[i][j];
      for (let k = 0; k < j; k++) sum -= lower[i][k] * lower[j][k];
      if (i === j) {
        if (!(sum > 0)) throw new Error('the final layer does not have full rank');
        lower[i][i] = Math.sqrt(sum);
      } else lower[i][j] = sum / lower[j][j];
    }
  }
  const projection = new Float32Array(size * size);
  rotation(size).forEach((row, r) => {
    for (let i = 0; i < size; i++) {
      let sum = 0;
      for (let k = 0; k <= i; k++) sum += row[k] * lower[i][k];
      projection[r * size + i] = sum;
    }
  });
  return projection;
}

async function pack() {
  /** @type {Record<string, Buffer>} */
  const files = {};
  for (const name of SOURCE.files) files[name] = await download(name);

  const config = JSON.parse(files['config.json'].toString('utf8'));
  if (config.model_type !== 'bert' || config.hidden_act !== 'gelu') throw new Error('the encoder runs BERT checkpoints with GELU only');
  const { hidden_size: hidden, num_hidden_layers: layers, num_attention_heads: heads, intermediate_size: inner } = config;
  const tensors = readTensors(files['model.safetensors']);
  const packer = new Packer();
  const matrix = (/** @type {string} */ name) => [...packer.putQuantized(tensors[`${name}.weight`]), packer.put(tensors[`${name}.bias`].data)];

  const [tokenWeights, tokenScales] = packer.putQuantized(tensors['embeddings.word_embeddings.weight']);
  const positions = packer.put(tensors['embeddings.position_embeddings.weight'].data.subarray(0, SOURCE.maximumTokens * hidden));
  const segment = packer.put(tensors['embeddings.token_type_embeddings.weight'].data.slice(0, hidden));
  const inputNorm = ['weight', 'bias'].map((part) => packer.put(tensors[`embeddings.LayerNorm.${part}`].data));
  const table = [];
  for (let layer = 0; layer < layers; layer++) {
    const at = `encoder.layer.${layer}.`;
    for (const name of ['attention.self.query', 'attention.self.key', 'attention.self.value', 'attention.output.dense', 'intermediate.dense', 'output.dense']) table.push(...matrix(at + name));
    for (const name of ['attention.output.LayerNorm', 'output.LayerNorm']) table.push(...['weight', 'bias'].map((part) => packer.put(tensors[`${at}${name}.${part}`].data)));
  }
  const layerTable = packer.put(Uint32Array.from(table));
  const projection = packer.put(equivalentProjection(Object.values(readTensors(files['2_Dense/model.safetensors']))[0]));
  const vocabulary = Buffer.from(files['vocab.txt'].toString('utf8').replace(/\r/g, '').replace(/\n+$/, ''), 'utf8');
  const vocabularyAt = packer.put(vocabulary);

  const header = Buffer.alloc(HEADER_BYTES);
  [hidden, layers, heads, inner, tokenWeights, tokenScales, positions, segment, ...inputNorm, layerTable, 0, projection].forEach((value, i) => header.writeUInt32LE(value, i * 4));
  const description = { name: SOURCE.name, source: SOURCE.repository, revision: SOURCE.revision, license: SOURCE.license, vocabularyAt, vocabularyBytes: vocabulary.length };
  Buffer.from(JSON.stringify(description), 'utf8').copy(header, DESCRIPTION_AT);
  const file = Buffer.concat([header, ...packer.parts]);

  fs.mkdirSync(path.join(ROOT, path.dirname(SOURCE.file)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, SOURCE.file), file);
  const record = {
    name: SOURCE.name, repository: SOURCE.repository, revision: SOURCE.revision, license: SOURCE.license,
    file: SOURCE.file, bytes: file.length, sha256: sha256(file),
    dimensions: hidden, innerSize: inner, layers, maximumTokens: SOURCE.maximumTokens, promptPrefix: SOURCE.promptPrefix,
    vocabularyAt, vocabularyBytes: vocabulary.length,
    sourceFiles: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]))
  };
  fs.writeFileSync(RECORD, `/**\n * The model this build ships. Written by scripts/pack-model.mjs; do not edit by hand.\n */\nexport const MODEL = Object.freeze(${JSON.stringify(record, null, 2)});\n`);
  console.log(`${SOURCE.file}: ${megabytes(file.length)}, sha256 ${record.sha256}`);
  if (record.sha256 !== MODEL.sha256) console.log('This is another model than before. lib/engine/model.js describes it now; its lines and topics must be fitted again (BUILD.md).');
}

function check() {
  const file = path.join(ROOT, MODEL.file);
  if (!fs.existsSync(file)) throw new Error(`${MODEL.file} is missing. Run \`npm run model\`.`);
  if (sha256(fs.readFileSync(file)) !== MODEL.sha256) throw new Error(`${MODEL.file} is not the model of lib/engine/model.js. Run \`npm run model\`.`);
  console.log(`${MODEL.file} is the model of lib/engine/model.js.`);
}

if (process.argv.includes('--check')) check();
else await pack();
