/** Sentences about prompts that more than one part of the page needs. */
import { collectingPrompts } from '../../lib/matching/matching.js';
import { shorten } from '../../lib/text.js';
import { count, counted, promptName } from '../format.js';

/** What a prompt is called in a message or in the name of a button. @param {{ name: string, text: string }} prompt */
export const calledPrompt = (prompt) => `“${shorten(promptName(prompt), 60)}”`;

/** "14 posts match, 9 more possibly", or "14 of your 320 posts match, …". @param {number} matches @param {number} possible @param {number} [all] */
export function foundText(matches, possible, all) {
  const posts = all === undefined ? (matches ? counted(matches, 'post') : 'No post') : `${matches ? count(matches) : 'None'} of your ${counted(all, 'post')}`;
  const verb = matches === 1 || posts === 'No post' ? 'matches' : 'match';
  return `${posts} ${verb}${possible ? `, ${count(possible)}${matches ? ' more' : ''} possibly` : ''}`;
}

/** What is collected at the moment, in one sentence that is always true. @param {Pick<import('../store.js').Store, 'settings'|'status'>} facts */
export function collectedNow({ settings, status }) {
  if (!settings.everySite && !settings.sites.some(({ enabled }) => enabled)) return 'No site is switched on, so nothing is collected. Choose sites in Settings.';
  const collecting = collectingPrompts(settings);
  const rule = collecting.length === 0 ? 'every post you scroll past is collected.'
    : `posts that match ${collecting.length === 1 ? calledPrompt(collecting[0]) : `any of ${collecting.length} prompts`} are collected.`;
  if (settings.paused) return `Paused. When you continue, ${rule}`;
  if (status && ['running', 'failed'].includes(status.upgrade.state)) return `Nothing is collected until the posts of your last version are here. Then ${rule}`;
  if (status?.model.state === 'failed' && collecting.length) return `Nothing is collected until the model on your computer can be started. Then ${rule}`;
  return collecting.length ? rule.replace('posts', 'Posts') : `No prompt collects, so ${rule}`;
}
