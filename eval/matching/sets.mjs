/**
 * The prompt-matching sets, read by the engine the extension ships (lib/engine), plus the truth about every pair.
 * Vectors are kept in .cache/readings, by model file and set, so a second run starts at once. After a change to how the
 * engine reads a text, delete that folder: the names of the files stay the same.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine } from '../../lib/engine/engine.js';
import { MODEL } from '../../lib/engine/model.js';
import { DIMENSIONS, VectorTable } from '../../lib/engine/vectors.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Reads a packaged file the way the extension does. @param {string} name */
export const openPackaged = async (name) => new Response(fs.readFileSync(path.join(ROOT, name)));

/** @param {string} file @returns {any[]} */
export const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

/**
 * @param {string} name   'dev' or 'exam'
 * @returns {Promise<{ prompts: any[], posts: any[], truth: Int8Array[], similarities: Float32Array[], familiar: Uint8Array, readPosts: any[], readPrompts: any[], table: VectorTable, vectors: Int8Array }>}
 *   readPosts and readPrompts have the fields lib/matching/matching.js needs;
 *   truth[prompt][post]: 1 yes, 0 no, -1 borderline (left out). A pair nobody looked at counts as no.
 */
export async function loadSet(name) {
  const folder = path.join(ROOT, 'eval/sets', name);
  const prompts = readLines(path.join(folder, 'prompts.jsonl'));
  const posts = readLines(path.join(folder, 'posts.jsonl'));
  const readings = await readTexts(name, posts.map((post) => post.text), prompts.map((prompt) => prompt.text));

  const postAt = new Map(posts.map((post, i) => [post.id, i]));
  const truthOf = new Map(prompts.map((prompt) => [prompt.id, new Int8Array(posts.length)]));
  const value = { yes: 1, no: 0, borderline: -1 };
  // judged.jsonl: pairs a blind reader looked at because some system proposed them (ENG-4)
  for (const label of [...readLines(path.join(folder, 'labels.jsonl')), ...readLines(path.join(folder, 'judged.jsonl'))]) {
    const row = truthOf.get(label.prompt);
    const at = postAt.get(label.post);
    if (row && at !== undefined) row[at] = value[label.label];
  }

  const table = await VectorTable.create(openPackaged);
  table.set(0, readings.posts);
  const similarities = prompts.map((_, i) => table.similarities(readings.prompts.slice(i * DIMENSIONS, (i + 1) * DIMENSIONS)));
  return {
    prompts,
    posts,
    truth: prompts.map((prompt) => /** @type {Int8Array} */ (truthOf.get(prompt.id))),
    similarities,
    familiar: readings.familiar,
    readPosts: posts.map((_, i) => ({ vector: readings.posts.subarray(i * DIMENSIONS, (i + 1) * DIMENSIONS), familiar: readings.familiar[i] === 1, answers: {} })),
    readPrompts: prompts.map((prompt, i) => ({ fingerprint: prompt.id, vector: readings.prompts.slice(i * DIMENSIONS, (i + 1) * DIMENSIONS), familiar: readings.familiarPrompts[i] === 1 })),
    table,
    vectors: readings.posts
  };
}

/** @param {string} name @param {string[]} posts @param {string[]} prompts */
async function readTexts(name, posts, prompts) {
  const cache = path.join(ROOT, '.cache/readings', `${name}-${MODEL.sha256.slice(0, 16)}-${posts.length}-${prompts.length}.bin`);
  // One line of DIMENSIONS + 1 numbers per text: its vector, then whether the model knows its language.
  const line = DIMENSIONS + 1;
  const size = (posts.length + prompts.length) * line;
  if (!fs.existsSync(cache) || fs.statSync(cache).size !== size) {
    const engine = await loadEngine(openPackaged);
    const bytes = new Int8Array(size);
    const write = (at, { vector, familiar }) => {
      bytes.set(vector, at * line);
      bytes[at * line + DIMENSIONS] = familiar ? 1 : 0;
    };
    posts.forEach((text, i) => write(i, engine.readPost(text)));
    prompts.forEach((text, i) => write(posts.length + i, engine.readPrompt(text)));
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, bytes);
  }
  const bytes = new Int8Array(new Uint8Array(fs.readFileSync(cache)).buffer);
  const vectorsOf = (from, count) => {
    const vectors = new Int8Array(count * DIMENSIONS);
    for (let i = 0; i < count; i++) vectors.set(bytes.subarray((from + i) * line, (from + i) * line + DIMENSIONS), i * DIMENSIONS);
    return vectors;
  };
  const familiarOf = (from, count) => Uint8Array.from({ length: count }, (_, i) => bytes[(from + i) * line + DIMENSIONS]);
  return {
    posts: vectorsOf(0, posts.length),
    familiar: familiarOf(0, posts.length),
    prompts: vectorsOf(posts.length, prompts.length),
    familiarPrompts: familiarOf(posts.length, prompts.length)
  };
}

/**
 * How early the posts a person wants come in the list, averaged over the prompts with at least three such posts.
 * @param {Int8Array[]} truth @param {Float32Array[]} scores @param {(prompt: number) => boolean} [chosen]
 */
export function meanAveragePrecision(truth, scores, chosen = () => true) {
  let sum = 0;
  let count = 0;
  truth.forEach((row, p) => {
    if (!chosen(p)) return;
    const order = [...row.keys()].filter((i) => row[i] >= 0).sort((a, b) => scores[p][b] - scores[p][a]);
    let hits = 0;
    let precision = 0;
    order.forEach((i, place) => {
      if (row[i] === 1) precision += ++hits / (place + 1);
    });
    if (hits < 3) return;
    sum += precision / hits;
    count++;
  });
  return { value: sum / count, prompts: count };
}

/**
 * Right and wrong matches of all pairs together at a line.
 * @param {Int8Array[]} truth
 * @param {(prompt: number, post: number) => boolean} accepts
 * @param {(prompt: number) => boolean} [chosen]
 */
export function countMatches(truth, accepts, chosen = () => true) {
  let right = 0;
  let wrong = 0;
  let missed = 0;
  let unrelated = 0;
  truth.forEach((row, p) => {
    if (!chosen(p)) return;
    for (let i = 0; i < row.length; i++) {
      if (row[i] < 0) continue;
      const accepted = accepts(p, i);
      if (row[i] === 1) accepted ? right++ : missed++;
      else {
        unrelated++;
        if (accepted) wrong++;
      }
    }
  });
  return { precision: right / Math.max(1, right + wrong), recall: right / Math.max(1, right + missed), wrongPerHundred: (100 * wrong) / Math.max(1, unrelated), right, wrong };
}
