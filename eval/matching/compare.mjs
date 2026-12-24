/**
 * Compares this version with the released 0.11.0 on a set (ENG-4). Run eval/matching/released.mjs for the set first.
 *
 *   node eval/matching/compare.mjs <dev|exam>
 *
 * Prints totals only, never a text of the set. The exam is scored once for each candidate: see eval/README.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BAND, judgeAll, LINES } from '../../lib/matching/matching.js';
import { computeTopics, topicName } from '../../lib/matching/topics.js';
import { countMatches, loadSet, meanAveragePrecision, ROOT } from './sets.mjs';

const name = process.argv[2];
const set = await loadSet(name);
const { prompts, posts, truth } = set;
const released = JSON.parse(fs.readFileSync(path.join(ROOT, `.cache/released-${name}.json`), 'utf8'));
const now = Object.fromEntries(Object.keys(LINES).map((strictness) => [strictness, set.readPrompts.map((prompt) => judgeAll(set.readPosts, set.table, prompt, strictness))]));
const strengths = now.balanced.map((judged) => judged.strengths);

const number = (value) => value.toFixed(3).padStart(9);
const pairs = truth.reduce((sum, row) => sum + row.filter((value) => value === 1).length, 0);
console.log(`${name}: ${prompts.length} prompts, ${posts.length} posts, ${pairs} wanted pairs\n`);

const groups = {
  'all prompts': () => true,
  'English prompts': (p) => prompts[p].lang === 'en',
  'other languages': (p) => prompts[p].lang !== 'en',
  'at most 4 words': (p) => prompts[p].text.trim().split(/\s+/).length <= 4,
  'more than 4 words': (p) => prompts[p].text.trim().split(/\s+/).length > 4
};
console.log('mean average precision      0.11.0      now   prompts');
for (const [label, chosen] of Object.entries(groups)) {
  const before = meanAveragePrecision(truth, released.match, chosen);
  console.log(label.padEnd(24), number(before.value), number(meanAveragePrecision(truth, strengths, chosen).value), String(before.prompts).padStart(7));
}

console.log('\nall pairs together        precision   recall   wrong of 100 unwanted');
const line = (label, at) => console.log(label.padEnd(24), number(at.precision), number(at.recall), number(at.wrongPerHundred));
for (const [label, threshold] of [['0.11.0 strict', 0.7], ['0.11.0 balanced', 0.5], ['0.11.0 lenient', 0.3]]) line(label, countMatches(truth, (p, i) => released.match[p][i] >= threshold));
for (const strictness of Object.keys(LINES)) {
  line(`now ${strictness}, match`, countMatches(truth, (p, i) => now[strictness][p].bands[i] === BAND.MATCH));
  line(`now ${strictness}, possible`, countMatches(truth, (p, i) => now[strictness][p].bands[i] >= BAND.POSSIBLE));
}

/** Precision when this many of the wanted posts are found, and recall at a precision. */
function curve(scores) {
  const all = [];
  truth.forEach((row, p) => row.forEach((value, i) => { if (value >= 0) all.push([scores[p][i], value]); }));
  all.sort((a, b) => b[0] - a[0]);
  let right = 0;
  return all.map(([, value], place) => ({ precision: (right += value) / (place + 1), recall: right / pairs }));
}
const before = curve(released.match);
const after = curve(strengths);
const at = countMatches(truth, (p, i) => released.match[p][i] >= 0.5);
const precisionAt = (points, recall) => points.find((point) => point.recall >= recall)?.precision ?? 0;
const recallAt = (points, precision) => points.reduce((best, point) => (point.precision >= precision ? point.recall : best), 0);
console.log(`\nprecision where 0.11.0 balanced finds ${(100 * at.recall).toFixed(0)}% of the wanted posts: 0.11.0 ${precisionAt(before, at.recall).toFixed(3)}, now ${precisionAt(after, at.recall).toFixed(3)}`);
for (const precision of [0.9, 0.7, 0.5]) console.log(`recall at ${precision * 100}% precision: 0.11.0 ${recallAt(before, precision).toFixed(3)}, now ${recallAt(after, precision).toFixed(3)}`);

const acceptable = posts.map((post) => new Set([post.topic, post.topicReader, ...(post.topicAlsoOk || [])]));
const topics = computeTopics(set.table, []);
for (const [label, topicOf] of [['0.11.0', (i) => released.topic[i]], ['now', (i) => topicName(topics[i])]]) {
  const labelled = posts.map((_, i) => i).filter((i) => topicOf(i));
  const right = labelled.filter((i) => acceptable[i].has(topicOf(i))).length;
  console.log(`topics ${label}: ${((100 * labelled.length) / posts.length).toFixed(0)}% of posts get one, a reader accepts ${((100 * right) / labelled.length).toFixed(1)}% of them`);
}
if (name === 'dev') console.log('(the topic layer was fitted on this set: see fit-topics.mjs for its cross-validated numbers)');
