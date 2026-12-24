/**
 * Measures the budgets of docs/ARCHITECTURE.md section 2 in Chrome for Testing.
 *
 *   npm run perf                                       everything, for dist/ext
 *   npm run perf -- dist/ext ../0.11.0/dist/ext        two builds side by side; the first one has to keep the budgets
 *   npm run perf -- save prompt                        only these scenarios (scripts/perf/scenarios.mjs)
 *
 * Other programs that are busy make every time longer. Every value is also added to dist/perf/results.jsonl.
 */
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { availableParallelism, loadavg } from 'node:os';
import path from 'node:path';
import { middle } from '../test/browser/helpers/speed.js';
import { readJson, ROOT } from './build.mjs';
import { Current } from './perf/current.mjs';
import { SCENARIOS } from './perf/scenarios.mjs';
import { Version011 } from './perf/version-0.11.mjs';

/** @typedef {import('./perf/scenarios.mjs').Measured} Measured */
/** @typedef {{ folder: string, version: string, driver: import('./perf/scenarios.mjs').Version, lines: Map<string, Measured>, problems: string[] }} Build */

const RESULTS = 'dist/perf/results.jsonl';

const words = process.argv.slice(2);
const isScenario = (/** @type {string} */ word) => word in SCENARIOS;
const folders = words.filter((word) => !isScenario(word));
const names = words.some(isScenario) ? words.filter(isScenario) : Object.keys(SCENARIOS);
const builds = await Promise.all((folders.length ? folders : ['dist/ext']).map((folder) => findBuild(path.resolve(ROOT, folder))));
/** How many programs wanted to compute at the same time during the last minute. */
const [load] = loadavg();

await fs.mkdir(path.dirname(path.join(ROOT, RESULTS)), { recursive: true });
for (const name of names) for (const build of builds) await measure(name, build);

console.log(tableOf(builds));
for (const { version, driver, lines, problems } of builds) {
  if (driver.most.posts < Current.most.posts) console.log(`${version} keeps at most ${driver.most.posts.toLocaleString('en')} posts and has ${driver.most.prompts === 1 ? 'one prompt' : `${driver.most.prompts} prompts`}.`);
  for (const { what, unit, values } of lines.values()) if (unit === 'ms' && values.length < 3) console.log(`${version} needs so long for "${what}" that it was measured only ${values.length === 1 ? 'once' : 'twice'}.`);
  for (const problem of problems) console.log(`${version} could not be measured, ${problem}`);
}
if (load > availableParallelism() / 4) console.log('The computer was busy with other programs when this began: expect shorter times when it is not.');
console.log(`\nMedians; every value is in ${RESULTS}. How it was measured:`);
for (const name of names) console.log(`  ${name.padEnd(8)} ${SCENARIOS[name].how}`);

const [wanted] = builds;
const missed = [...wanted.lines.values()].filter((line) => !isKept(line));
if (missed.length) console.log(`\n${wanted.version} misses ${missed.length === 1 ? 'a budget' : `${missed.length} budgets`}: ${missed.map(({ what }) => what).join('; ')}.`);
if (missed.length || wanted.problems.length) process.exitCode = 1;

/** @param {string} folder @returns {Promise<Build>} */
async function findBuild(folder) {
  if (!existsSync(path.join(folder, 'manifest.json'))) {
    console.error(`${folder} is neither a built extension nor one of the scenarios: ${Object.keys(SCENARIOS).join(', ')}.`);
    process.exit(1);
  }
  const { version } = await readJson(path.join(folder, 'manifest.json'));
  return { folder, version, driver: version.startsWith('0.11.') ? Version011 : Current, lines: new Map(), problems: [] };
}

/** @param {string} name @param {Build} build */
async function measure(name, { folder, version, driver, lines, problems }) {
  console.error(`${name}: ${version} …`);
  try {
    for await (const line of SCENARIOS[name].measure(driver, folder)) {
      lines.set(line.what, line);
      await fs.appendFile(path.join(ROOT, RESULTS), `${JSON.stringify({ at: new Date().toISOString(), version, folder, scenario: name, ...line })}\n`);
    }
  } catch (error) {
    problems.push(`${name}: ${error instanceof Error ? error.message : error}`);
  }
}

/** @param {Build[]} builds */
function tableOf(builds) {
  const lines = new Map(builds.flatMap((build) => [...build.lines]));
  const rows = [['', 'at most', ...builds.map(({ version }) => version), '']];
  for (const { what, unit, budget } of lines.values()) {
    const cells = builds.map((build) => build.lines.get(what)).map((line) => (line ? withUnit(middle(line.values), unit) : '-'));
    const line = builds[0].lines.get(what);
    rows.push([what, budget === undefined ? '' : withUnit(budget, unit), ...cells, budget === undefined ? '' : line && isKept(line) ? 'pass' : 'FAIL']);
  }
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  return rows.map((row) => row.map((cell, column) => (column ? cell.padStart(widths[column]) : cell.padEnd(widths[column]))).join('   ').trimEnd()).join('\n');
}

/** @param {Measured} line */
function isKept({ budget, values }) {
  return budget === undefined || middle(values) <= budget;
}

/** @param {number} value @param {string} unit */
function withUnit(value, unit) {
  return `${value.toLocaleString('en', { maximumFractionDigits: value < 100 ? 1 : 0 })} ${unit}`;
}
