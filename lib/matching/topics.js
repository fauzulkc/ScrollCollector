/**
 * Topics: what a post is about, from a fixed list. They label, filter and can be ignored; they never decide what is
 * collected (that is what prompts are for). The person can put another topic on a post, and theirs stays.
 *
 * The label comes from a small layer on top of the post's vector (lib/matching/topic-layer.js, fitted by
 * eval/matching/fit-topics.mjs): one multiplication per topic, with the same code that compares prompts.
 */
import { TOPIC_LAYER } from './topic-layer.js';
import { DIMENSIONS } from '../engine/vectors.js';

/** @typedef {{ id: string, name: string }} Topic */

/** @type {readonly Topic[]} ids and names as in every earlier version */
export const TOPICS = Object.freeze(['Health', 'Jobs', 'Politics', 'Tech/AI', 'Weather', 'Ad', 'News', 'Entertainment', 'Promotion',
  'Personal Opinion', 'Portfolio', 'Product Showcase', 'Immigration', 'Migration', 'Study', 'International News', 'Sports', 'Events',
  'Blog', 'Vlog', 'Culture', 'NGO', 'Policy', 'Release', 'History'].map((name, i) => Object.freeze({ id: `t${i + 1}`, name })));

/** Below this share of the layer's confidence a post gets no topic. */
export const LEAST_CONFIDENCE = 0.3;

/** @param {string|null} id */
export const topicName = (id) => TOPICS.find((topic) => topic.id === id)?.name || '';

/**
 * The computed topic of every post in a table.
 * @param {import('../engine/vectors.js').VectorTable} table
 * @param {string[]} hidden   topic ids the person does not use
 * @returns {(string|null)[]} by position in the table
 */
export function computeTopics(table, hidden) {
  // The last row of the layer means "none of these".
  const rows = TOPIC_LAYER.biases.length;
  /** 1 for a post with words: the vector of one without is nothing but zeros, and the layer would still have a favourite. */
  const hasWords = new Uint8Array(table.length);
  const logits = Array.from({ length: rows }, (_, k) => {
    const products = table.products(weights().subarray(k * DIMENSIONS, (k + 1) * DIMENSIONS));
    const logit = new Float32Array(products.length);
    for (let i = 0; i < logit.length; i++) {
      logit[i] = products[i] * TOPIC_LAYER.scales[k] + TOPIC_LAYER.biases[k];
      if (products[i]) hasWords[i] = 1;
    }
    return logit;
  });
  const shown = TOPICS.map((topic) => !hidden.includes(topic.id));
  return Array.from({ length: table.length }, (_, i) => {
    if (!hasWords[i]) return null;
    let best = -1;
    let highest = -Infinity;
    for (let k = 0; k < rows; k++) {
      const visible = k === TOPICS.length || shown[k];
      if (visible && logits[k][i] > highest) {
        highest = logits[k][i];
        best = k;
      }
    }
    let total = 0;
    for (let k = 0; k < rows; k++) total += Math.exp(logits[k][i] - highest);
    return best < TOPICS.length && 1 / total >= LEAST_CONFIDENCE ? TOPICS[best].id : null;
  });
}

/** @type {Int8Array|undefined} */
let unpacked;
function weights() {
  unpacked ??= Int8Array.from(atob(TOPIC_LAYER.weights), (character) => (character.charCodeAt(0) << 24) >> 24);
  return unpacked;
}
