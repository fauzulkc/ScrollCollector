/** Reads a file that was exported earlier: the JSON of this version, or that of 0.11.0. Pure: nothing is changed here. */
import { postsFromV3, withoutDoubles } from '../collection/import-v3.js';
import { readSettings } from '../settings/settings.js';
import { FORMAT, VERSION } from './json.js';

/** @typedef {import('../messages.js').RestoredPost} RestoredPost */

const OLD_SCHEMA = 'scrollcollector.export/v2';

/** The posts of a file cannot be restored; `message` says why, in a sentence for the person. */
export class NotRestored extends Error {}

/**
 * @param {string} text   content of the file
 * @returns {{ posts: RestoredPost[], prompts: import('../settings/settings.js').Prompt[], broken: number }}
 *   the posts oldest first, as they were collected; `broken`: entries of the file that are no posts and are left out
 */
export function readBackup(text) {
  const file = parsed(text);
  if (file?.format === FORMAT && file.version > VERSION) throw new NotRestored('This file was saved by a newer version of ScrollCollector. Nothing was changed. Update the extension, then choose the file again.');
  const isOld = file?.schema === OLD_SCHEMA;
  const entries = isOld ? file.items : file?.format === FORMAT ? file.posts : undefined;
  if (!Array.isArray(entries)) throw new NotRestored('This file is damaged, or it is not a JSON file from ScrollCollector. Nothing was changed. Choose another file.');

  const found = entries.map((entry) => (isOld ? postsFromV3(entry, Date.now()) : [entry]).filter(isPost));
  const posts = isOld ? withoutDoubles(found.flat()) : found.flat().sort((a, b) => a.at - b.at);
  if (!posts.length) throw new NotRestored('There are no posts in this file. Nothing was changed.');
  const prompts = isOld ? [{ id: 'main', text: file.prompt, enabled: file.promptFilterEnabled }] : file.prompts;
  return { posts, prompts: readSettings({ prompts }).prompts, broken: found.filter((some) => !some.length).length };
}

/** @param {string} text @returns {any} undefined when it is not JSON */
function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Whether the service worker can store it; it checks every field itself. @param {any} entry */
const isPost = (entry) => [entry?.key, entry?.site, entry?.text].every((value) => typeof value === 'string' && value.trim() !== '');
