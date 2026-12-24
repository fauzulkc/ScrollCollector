/**
 * Sets the scale that turns similarity into strength (lib/matching/calibration.js), on eval/sets/dev.
 *
 * Strength 50 is the `match` line of the balanced setting: at least half of the posts above it are wanted, although
 * only one pair in 150 of the set is. Strength 25 is its `possible` line: four of five wanted posts are above it.
 * Both are measured over the English prompts and the posts whose language the model reads.
 *
 *   node eval/matching/fit-lines.mjs           report and write
 *   node eval/matching/fit-lines.mjs --report  only the report
 */
import fs from 'node:fs';
import path from 'node:path';
import { MODEL } from '../../lib/engine/model.js';
import { countMatches, loadSet, meanAveragePrecision, ROOT } from './sets.mjs';

const PRECISION_OF_MATCH = 0.5;
const RECALL_OF_POSSIBLE = 0.8;

const { prompts, truth, similarities, familiar } = await loadSet('dev');
const english = prompts.map((prompt) => prompt.lang === 'en');

/** The two similarities, from the pairs of some prompts. @param {(prompt: number) => boolean} chosen */
function findLines(chosen) {
  const pairs = [];
  truth.forEach((row, p) => {
    if (!english[p] || !chosen(p)) return;
    for (let i = 0; i < row.length; i++) if (row[i] >= 0 && familiar[i]) pairs.push([similarities[p][i], row[i]]);
  });
  pairs.sort((a, b) => b[0] - a[0]);
  const wanted = pairs.filter((pair) => pair[1] === 1).length;
  let right = 0;
  let match = pairs[0][0];
  let possible = pairs[0][0];
  pairs.forEach(([similarity, yes], place) => {
    right += yes;
    if (right / (place + 1) >= PRECISION_OF_MATCH) match = similarity;
    if (right <= wanted * RECALL_OF_POSSIBLE) possible = similarity;
  });
  return { match, possible };
}

const lines = findLines(() => true);
// strength = 1 / (1 + e^-(slope * similarity + intercept)) is 0.5 at `match` and 0.25 at `possible`
const slope = Math.log(3) / (lines.match - lines.possible);
const calibration = { model: MODEL.sha256, slope: Number(slope.toFixed(4)), intercept: Number((-slope * lines.match).toFixed(4)) };
const strength = (similarity) => 1 / (1 + Math.exp(-(calibration.slope * similarity + calibration.intercept)));

const ranking = meanAveragePrecision(truth, similarities);
console.log(`mean average precision ${ranking.value.toFixed(3)} over ${ranking.prompts} prompts; match from similarity ${lines.match.toFixed(3)}, possible from ${lines.possible.toFixed(3)}`);
console.log('strength from   precision   recall   wrong of 100 unwanted   (English prompts; a post in a language the model does not read never matches)');
for (const line of [0.8, 0.7, 0.65, 0.6, 0.5, 0.4, 0.35, 0.25, 0.2, 0.15, 0.1]) {
  const at = countMatches(truth, (p, i) => familiar[i] === 1 && strength(similarities[p][i]) >= line, (p) => english[p]);
  console.log(`${String(Math.round(line * 100)).padStart(8)} ${at.precision.toFixed(2).padStart(13)} ${at.recall.toFixed(2).padStart(10)} ${at.wrongPerHundred.toFixed(2).padStart(12)}`);
}

// The same rule fitted without the prompts it is measured on.
const folds = Array.from({ length: 6 }, (_, fold) => findLines((p) => p % 6 !== fold));
for (const name of /** @type {const} */ (['match', 'possible'])) {
  const at = countMatches(truth, (p, i) => familiar[i] === 1 && similarities[p][i] >= folds[p % 6][name], (p) => english[p]);
  console.log(`cross-validated ${name}: precision ${at.precision.toFixed(2)}, recall ${at.recall.toFixed(2)}; line between ${Math.min(...folds.map((f) => f[name])).toFixed(3)} and ${Math.max(...folds.map((f) => f[name])).toFixed(3)}`);
}

if (!process.argv.includes('--report')) {
  fs.writeFileSync(path.join(ROOT, 'lib/matching/calibration.js'),
    `/** The scale from similarity to strength. Written by eval/matching/fit-lines.mjs for the model file named in it; do not edit by hand. */\nexport const CALIBRATION = Object.freeze(${JSON.stringify(calibration)});\n`);
  console.log('lib/matching/calibration.js written');
}
