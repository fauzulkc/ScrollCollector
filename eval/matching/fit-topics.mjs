/**
 * Fits the topic layer (lib/matching/topic-layer.js) on eval/sets/dev: one weight vector and one bias per topic, plus
 * one for "none of these". Multinomial logistic regression with weight decay, on the vectors the extension stores.
 *
 *   node eval/matching/fit-topics.mjs           report five-fold cross-validated agreement, then fit on everything and write
 *   node eval/matching/fit-topics.mjs --report  only the report
 */
import fs from 'node:fs';
import path from 'node:path';
import { MODEL } from '../../lib/engine/model.js';
import { DIMENSIONS, VECTOR_SCALE } from '../../lib/engine/vectors.js';
import { LEAST_CONFIDENCE, TOPICS } from '../../lib/matching/topics.js';
import { loadSet, ROOT } from './sets.mjs';

const CLASSES = TOPICS.length + 1; // the last one is "none"
const DECAY = 0.0001;
const STEPS = 150;
const RATE = 2; // the loss is smooth with a constant below 0.5 for vectors of length 1

const { posts, vectors } = await loadSet('dev');
const classOf = (name) => {
  const at = TOPICS.findIndex((topic) => topic.name === name);
  return at < 0 ? CLASSES - 1 : at;
};
// Two readers labelled every post; where they differ each label counts half.
const readers = posts.map((post) => [classOf(post.topic), classOf(post.topicReader)]);
const acceptable = posts.map((post, i) => new Set([...readers[i], ...(post.topicAlsoOk || []).map(classOf)]));
const inputs = Float32Array.from(vectors, (value) => value / VECTOR_SCALE);

/**
 * Accelerated gradient descent. Everything is Float32Array and laid out by topic, which keeps one fit near a second.
 * @param {number[]} rows
 * @returns {{ weights: Float32Array, biases: Float32Array, loss: number }}
 */
function fit(rows) {
  const count = rows.length;
  const x = new Float32Array(count * DIMENSIONS);
  rows.forEach((row, i) => x.set(inputs.subarray(row * DIMENSIONS, (row + 1) * DIMENSIONS), i * DIMENSIONS));
  const weights = new Float32Array(CLASSES * DIMENSIONS);
  const biases = new Float32Array(CLASSES);
  const lastW = new Float32Array(weights.length);
  const lastB = new Float32Array(CLASSES);
  const logits = new Float32Array(count * CLASSES);
  const gradient = new Float32Array(DIMENSIONS);
  let loss = 0;
  for (let step = 1; step <= STEPS; step++) {
    // Look ahead along the last move (Nesterov), then step against the gradient found there.
    const ahead = (step - 1) / (step + 2);
    for (let w = 0; w < weights.length; w++) {
      const now = weights[w];
      weights[w] = now + ahead * (now - lastW[w]);
      lastW[w] = now;
    }
    for (let k = 0; k < CLASSES; k++) {
      const now = biases[k];
      biases[k] = now + ahead * (now - lastB[k]);
      lastB[k] = now;
      const row = weights.subarray(k * DIMENSIONS, (k + 1) * DIMENSIONS);
      for (let i = 0, at = 0; i < count; i++) {
        let sum = biases[k];
        for (let d = 0; d < DIMENSIONS; d += 4, at += 4) sum += row[d] * x[at] + row[d + 1] * x[at + 1] + row[d + 2] * x[at + 2] + row[d + 3] * x[at + 3];
        logits[i * CLASSES + k] = sum;
      }
    }
    loss = 0;
    for (let i = 0; i < count; i++) {
      const own = logits.subarray(i * CLASSES, (i + 1) * CLASSES);
      let highest = -Infinity;
      for (let k = 0; k < CLASSES; k++) if (own[k] > highest) highest = own[k];
      let total = 0;
      for (let k = 0; k < CLASSES; k++) total += own[k] = Math.exp(own[k] - highest);
      for (let k = 0; k < CLASSES; k++) {
        const wanted = (readers[rows[i]][0] === k ? 0.5 : 0) + (readers[rows[i]][1] === k ? 0.5 : 0);
        own[k] /= total;
        if (wanted) loss -= (wanted * Math.log(own[k] + 1e-9)) / count;
        own[k] -= wanted;
      }
    }
    for (let k = 0; k < CLASSES; k++) {
      gradient.fill(0);
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const error = logits[i * CLASSES + k];
        sum += error;
        if (error < 1e-4 && error > -1e-4) continue;
        for (let d = 0, at = i * DIMENSIONS; d < DIMENSIONS; d++, at++) gradient[d] += error * x[at];
      }
      for (let d = 0, w = k * DIMENSIONS; d < DIMENSIONS; d++, w++) weights[w] -= RATE * (gradient[d] / count + DECAY * weights[w]);
      biases[k] -= RATE * (sum / count);
    }
  }
  return { weights, biases, loss };
}

/** The best topic and its confidence. */
function read({ weights, biases }, row) {
  const logits = Array.from({ length: CLASSES }, (_, k) => {
    let sum = biases[k];
    for (let d = 0; d < DIMENSIONS; d++) sum += weights[k * DIMENSIONS + d] * inputs[row * DIMENSIONS + d];
    return sum;
  });
  const highest = Math.max(...logits);
  return { topic: logits.indexOf(highest), confidence: 1 / logits.reduce((sum, logit) => sum + Math.exp(logit - highest), 0) };
}

const everyRow = posts.map((_, i) => i);
const started = performance.now();
const results = [];
for (let fold = 0; fold < 5; fold++) {
  const layer = fit(everyRow.filter((row) => row % 5 !== fold));
  if (!fold) console.log(`loss ${layer.loss.toFixed(4)} after ${STEPS} steps, weight decay ${DECAY}`);
  for (const row of everyRow) if (row % 5 === fold) results.push({ row, ...read(layer, row) });
}
console.log(`cross-validated on ${posts.length} posts (${((performance.now() - started) / 1000).toFixed(0)} s)`);
for (const least of [0, 0.2, LEAST_CONFIDENCE, 0.4, 0.5]) {
  const shown = results.filter((result) => result.topic < CLASSES - 1 && result.confidence >= least);
  const right = shown.filter((result) => acceptable[result.row].has(result.topic)).length;
  console.log(`confidence at least ${least.toFixed(2)}: ${((100 * shown.length) / posts.length).toFixed(0)}% of posts get a topic, ${((100 * right) / shown.length).toFixed(1)}% of those acceptable to a reader`);
}

if (!process.argv.includes('--report')) {
  const { weights, biases } = fit(everyRow);
  const stored = new Int8Array(CLASSES * DIMENSIONS);
  const scales = [];
  for (let k = 0; k < CLASSES; k++) {
    const row = weights.subarray(k * DIMENSIONS, (k + 1) * DIMENSIONS);
    const unit = Math.max(...row.map(Math.abs)) / 127;
    row.forEach((value, d) => { stored[k * DIMENSIONS + d] = Math.round(value / unit); });
    scales.push(Number((unit / VECTOR_SCALE).toPrecision(7)));
  }
  const layer = { model: MODEL.sha256, biases: [...biases].map((bias) => Number(bias.toFixed(5))), scales, weights: Buffer.from(stored.buffer).toString('base64') };
  fs.writeFileSync(path.join(ROOT, 'lib/matching/topic-layer.js'),
    `/** The topic layer. Written by eval/matching/fit-topics.mjs for the model file named in it; do not edit by hand. */\nexport const TOPIC_LAYER = Object.freeze(${JSON.stringify(layer)});\n`);
  console.log('lib/matching/topic-layer.js written');
}
