/** Reads a file that was exported earlier: the JSON of this version, or that of 0.11.0. Pure: nothing is changed here. */
import { newPost } from '../collection/collection.js';
import { postsFromV3, withoutDoubles } from '../collection/import-v3.js';
import { CLOUD_PROVIDERS, knownTopic, MAXIMUM_PROMPTS, readSettings } from '../settings/settings.js';
import { siteOf } from '../sites.js';
import { FORMAT, VERSION } from './json.js';

/** @typedef {import('../collection/collection.js').NewPost} NewPost */

const OLD_SCHEMA = 'scrollcollector.export/v2';

/** The posts of a file cannot be restored; `message` says why, in a sentence for the person. */
export class NotRestored extends Error {}

/**
 * @param {string} text   content of the file
 * @returns {{ posts: NewPost[], prompts: import('../settings/settings.js').Prompt[], broken: number, isOld: boolean }}
 *   the posts oldest first, as they were collected; `broken`: entries of the file that are no posts and are left out;
 *   `isOld`: 0.11.0 saved it, which did not write everything into its files
 */
export function readBackup(text) {
  const file = parsed(text);
  if (file?.format === FORMAT && file.version > VERSION) throw new NotRestored('This file was saved by a newer version of ScrollCollector. Nothing was changed. Update the extension, then choose the file again.');
  const isOld = file?.schema === OLD_SCHEMA;
  const entries = isOld ? file.items : file?.format === FORMAT ? file.posts : undefined;
  if (!Array.isArray(entries)) throw new NotRestored('This file is damaged, or it is not a JSON file from ScrollCollector. Nothing was changed. Choose another file.');

  const found = entries.map((entry) => (isOld ? postsFromV3(entry, Date.now()) : [entry]).map(asRestored).filter((post) => post !== null));
  const posts = isOld ? withoutDoubles(found.flat()) : found.flat().sort((a, b) => a.at - b.at);
  if (!posts.length) throw new NotRestored('There are no posts in this file. Nothing was changed.');
  const prompts = isOld ? [{ id: 'main', text: file.prompt, enabled: file.promptFilterEnabled }] : file.prompts;
  return { posts, prompts: readSettings({ prompts }).prompts, broken: found.filter((some) => !some.length).length, isOld };
}

/** @param {string} text @returns {any} undefined when it is not JSON */
function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A post of a file as it is stored. The file is not trusted: it may have been changed by hand or by another program.
 * What was only a possible match is one again, unless the person has marked it.
 * @param {any} saved
 * @returns {NewPost|null} null when it is no post
 */
export function asRestored(saved) {
  const site = siteOf(saved?.site);
  const post = newPost(saved, site);
  if (!site || !post) return null;
  const at = Number(saved.at) || Date.parse(saved.at);
  const [favourite, kept] = [saved.favourite === true, saved.kept === true];
  return {
    ...post,
    at: at > 0 && at <= post.at ? at : post.at,
    collected: saved.collected !== false || favourite || kept,
    favourite,
    kept,
    topic: knownTopic(saved.topic) || null,
    answers: answersIn(saved.answers)
  };
}

/** The second opinions in a file. They are about the words of a prompt, so they are as good here. @param {any} answers @returns {NewPost['answers']} */
function answersIn(answers) {
  const isAnswer = (/** @type {[string, any]} */ [prompt, answer]) => /^[0-9a-z]{1,12}$/.test(prompt) &&
    typeof answer?.probability === 'number' && answer.probability >= 0 && answer.probability <= 1 && ['browser', ...CLOUD_PROVIDERS].includes(answer.by);
  return Object.fromEntries(Object.entries(answers ?? {}).filter(isAnswer).slice(0, 2 * MAXIMUM_PROMPTS)
    .map(([prompt, { probability, by, at }]) => [prompt, { probability, by, at: Number(at) || 0 }]));
}
