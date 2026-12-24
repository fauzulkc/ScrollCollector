/**
 * Scores a set with the released 0.11.0, by its own code and model, for comparison (ENG-4).
 *
 *   node eval/matching/released.mjs <checkout of tag v0.11.0, with npm ci and npm run fetch:models done> <dev|exam>
 *
 * Writes .cache/released-<set>.json: { match: strength[prompt][post], topic: label[post] }.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readLines, ROOT } from './sets.mjs';

const [checkout, name] = process.argv.slice(2);
const load = (file) => import(pathToFileURL(path.join(path.resolve(checkout), file)).href);
const { createEmbedder } = await load('eval/lib/embed-node.mjs');
const { createSystem1Scorer } = await load('lib/decision/system1-scorer.js');
const { normalizeForDecision } = await load('lib/decision/state.js');
const { getModelSpec } = await load('lib/decision/models.js');
const defaults = await load('lib/bg/defaults.js');

const folder = path.join(ROOT, 'eval/sets', name);
const prompts = readLines(path.join(folder, 'prompts.jsonl'));
const posts = readLines(path.join(folder, 'posts.jsonl'));
const tags = defaults.defaultTrackedTags().filter((tag) => defaults.DEFAULT_TAG_LABELS.includes(tag.label)).map((tag) => ({ label: tag.label, description: tag.prompt }));

const embedder = await createEmbedder('minilm', { cache: false });
const scorer = createSystem1Scorer({
  embed: async (texts) => {
    const vectors = [];
    for (const text of texts) vectors.push((await embedder.embedRaw([text]))[0]); // one text per call, as in the extension
    return vectors;
  },
  calibration: JSON.parse(fs.readFileSync(path.join(checkout, 'lib/decision/calibration/minilm.q8.json'), 'utf8')),
  modelSpec: getModelSpec('minilm')
});
const questions = Object.fromEntries([['primary_tag', true], ...prompts.map((prompt) => [`lens:${prompt.id}`, true])]);
const spec = { tags, questions, lenses: prompts.map((prompt) => ({ id: prompt.id, prompt: { raw: prompt.text } })) };
const started = performance.now();
const match = prompts.map(() => new Array(posts.length).fill(0));
const topic = [];
for (let i = 0; i < posts.length; i++) {
  const [result] = await scorer.decideItems([{ id: posts[i].id, text: normalizeForDecision(posts[i].text) }], spec);
  prompts.forEach((prompt, p) => { match[p][i] = result.answers?.[`lens:${prompt.id}`]?.noul ?? 0; });
  topic.push(result.answers?.primary_tag?.choice ?? null);
}
await embedder.dispose();
fs.mkdirSync(path.join(ROOT, '.cache'), { recursive: true });
fs.writeFileSync(path.join(ROOT, `.cache/released-${name}.json`), JSON.stringify({ match, topic }));
console.log(`${name}: ${posts.length} posts, ${prompts.length} prompts, ${tags.length} tags in ${((performance.now() - started) / 1000).toFixed(0)} s`);
