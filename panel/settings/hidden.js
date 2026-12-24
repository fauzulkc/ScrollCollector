/** What the ignore lists hide in the collection. Pure. */
import { compileIgnoreRules } from '../../lib/matching/ignore.js';
import { defaultSettings } from '../../lib/settings/settings.js';
import { IGNORED } from '../view.js';

/** @typedef {import('../view.js').Study} Study */
/** @typedef {import('../../lib/settings/settings.js').Ignored} Ignored */

/** Every collected post that is hidden, by whichever list. @param {Study} study */
export const hiddenPosts = ({ posts, places }) => posts.filter((post, i) => places[i] === IGNORED && post.collected);

/**
 * How many posts of the collection one list hides. Whether a topic hides a post depends on what the post matches, and
 * study() has decided that already: hidden by its topic is what no other list explains.
 * @param {Study} study
 * @param {Ignored} ignored
 * @param {keyof Ignored} list
 */
export function countHidden(study, ignored, list) {
  const { reasonOf } = compileIgnoreRules(list === 'topics' ? ignored : { ...defaultSettings().ignored, [list]: ignored[list] });
  const hidden = hiddenPosts(study);
  const explained = hidden.filter(reasonOf).length;
  return list === 'topics' ? hidden.length - explained : explained;
}
