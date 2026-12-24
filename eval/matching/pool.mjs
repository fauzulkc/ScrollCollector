/**
 * Blind judging of the pairs nobody labelled (ENG-4): the 15 strongest posts per prompt of this version and of 0.11.0.
 *
 *   node eval/matching/pool.mjs write <dev|exam> <folder> [parts]     judge-1.txt …, shuffled, no system named
 *   node eval/matching/pool.mjs merge <dev|exam> <folder> <answers>   two readers' answers -> eval/sets/<set>/judged.jsonl
 *
 * <answers>: a JSON file, [{ reader, judgements: [{ prompt, yes: [post id], borderline: [post id] }] }].
 * Prints counts only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadSet, readLines, ROOT } from './sets.mjs';

const DEEP = 15;
const [command, name, folder, last] = process.argv.slice(2);
const { prompts, posts, similarities } = await loadSet(name);
const released = JSON.parse(fs.readFileSync(path.join(ROOT, `.cache/released-${name}.json`), 'utf8'));
const labelled = new Set(readLines(path.join(ROOT, 'eval/sets', name, 'labels.jsonl')).map((label) => `${label.prompt} ${label.post}`));

const pool = prompts.map((prompt, p) => {
  const found = new Set();
  for (const scores of [similarities[p], released.match[p]]) {
    const order = [...posts.keys()].sort((a, b) => scores[b] - scores[a]);
    for (const i of order.slice(0, DEEP)) if (!labelled.has(`${prompt.id} ${posts[i].id}`)) found.add(i);
  }
  // By id, which says nothing about the system or the strength.
  return { prompt, posts: [...found].map((i) => posts[i]).sort((a, b) => (a.id < b.id ? -1 : 1)) };
});

if (command === 'write') {
  const parts = Array.from({ length: Number(last || 6) }, () => /** @type {typeof pool} */ ([]));
  const size = (part) => part.reduce((sum, entry) => sum + entry.posts.length, 0);
  for (const entry of [...pool].sort((a, b) => b.posts.length - a.posts.length)) parts.reduce((a, b) => (size(b) < size(a) ? b : a)).push(entry);
  fs.mkdirSync(folder, { recursive: true });
  parts.forEach((part, n) => {
    const lines = part.flatMap(({ prompt, posts: shown }) => [`\n########## PROMPT ${prompt.id}`, `What the person typed: ${prompt.text}`, `What they mean: ${prompt.rule}`, '',
      ...shown.map((post) => `[${post.id}] ${post.text.replace(/\s+/g, ' ')}`)]);
    fs.writeFileSync(path.join(folder, `judge-${n + 1}.txt`), lines.join('\n'));
  });
  console.log(`${size(pool)} pairs in ${parts.length} parts: ${parts.map(size).join(', ')}`);
} else {
  const answers = JSON.parse(fs.readFileSync(last, 'utf8'));
  const counts = { yes: 0, no: 0, borderline: 0 };
  let agreed = 0;
  let strangers = 0;
  const lines = pool.flatMap(({ prompt, posts: shown }) => {
    const known = new Set(shown.map((post) => post.id));
    const readers = answers.flatMap((answer) => answer.judgements.filter((judgement) => judgement.prompt === prompt.id));
    if (readers.length !== 2 && shown.length) throw new Error(`${prompt.id} has ${readers.length} readers`);
    for (const reader of readers) strangers += [...reader.yes, ...reader.borderline].filter((id) => !known.has(id)).length;
    return shown.map((post) => {
      const [one, other] = readers.map((reader) => (reader.yes.includes(post.id) ? 'yes' : reader.borderline.includes(post.id) ? 'borderline' : 'no'));
      if (one === other) agreed++;
      const label = one === other ? one : 'borderline';
      counts[label]++;
      return JSON.stringify({ prompt: prompt.id, post: post.id, label });
    });
  });
  fs.writeFileSync(path.join(ROOT, 'eval/sets', name, 'judged.jsonl'), `${lines.join('\n')}\n`);
  console.log(`${lines.length} pairs, readers agree on ${((100 * agreed) / lines.length).toFixed(1)}%, ${JSON.stringify(counts)}, ids not in the list: ${strangers}`);
}
