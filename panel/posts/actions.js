/** What a person can do with posts. Where something disappears from the list, a message says so and offers to take it back. */
import { PLACE } from '../../lib/matching/matching.js';
import { MESSAGE, UNDO_SECONDS } from '../../lib/messages.js';
import { counted } from '../format.js';
import { IGNORED } from '../view.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../view.js').PanelPost} PanelPost */

/** @param {Store} store @param {number[]} rows @param {string} said   what happened */
export async function removePosts(store, rows, said) {
  const answer = await store.command(MESSAGE.REMOVE_POSTS, { rows });
  if (answer.ok) store.notify(said, { label: 'Undo', run: () => store.command(MESSAGE.UNDO, { undo: answer.undo }) }, UNDO_SECONDS);
}

/** @param {Store} store @param {PanelPost} post */
export const removePost = (store, post) => removePosts(store, [post.row], post.author ? `Removed the post by ${post.author}.` : 'Removed the post.');

/** @param {Store} store @param {PanelPost} post */
export const switchFavourite = (store, post) => mark(store, post, MESSAGE.SET_FAVOURITE, { favourite: !post.favourite }, { favourite: post.favourite });

/** @param {Store} store @param {PanelPost} post */
export const switchKept = (store, post) => mark(store, post, MESSAGE.SET_KEPT, { kept: !post.kept }, { kept: post.kept }, post.kept ? 'No longer kept.' : 'Kept, whatever your prompts are.');

/** @param {Store} store @param {PanelPost} post @param {string|null} topic   null = the computed one */
export const setTopic = (store, post, topic) => mark(store, post, MESSAGE.SET_TOPIC, { topic }, { topic: post.topic });

/** The list that shows a post right now, if any does. @param {Store} store @param {number} row */
const listWith = ({ view, posts }, row) => /** @type {const} */ (['list', 'possible', 'earlier']).find((name) => view[name].some((position) => posts[position].row === row));

/**
 * Changes one post. Where it then moves to another list or out of all of them, a message says so.
 * @param {Store} store @param {PanelPost} post @param {string} type @param {object} fields
 * @param {object} before   the fields that take it back
 * @param {string} [said]   for what cannot be seen on the card
 */
async function mark(store, { row }, type, fields, before, said) {
  const from = listWith(store, row);
  const answer = await store.command(type, { rows: [row], ...fields });
  await store.last;
  if (!answer.ok) return;
  const to = listWith(store, row);
  if (to !== from) store.notify(to === 'list' ? 'The post is in your list now.' : 'The post is no longer in this list.', { label: 'Undo', run: () => store.command(type, { rows: [row], ...before }) });
  else if (said) store.notify(said);
}

/** @param {Store} store @param {string} url */
export async function copyLink(store, url) {
  try {
    await navigator.clipboard.writeText(url);
    store.notify('Link copied.');
  } catch {
    store.notify('The link could not be copied. Open the post and copy its address there.');
  }
}

/** @param {Store} store @param {import('./facts.js').Ignorable} ignorable */
export async function switchIgnored(store, { list, value, name, isIgnored }) {
  const stop = () => store.change({ type: 'stop-ignoring', list, value });
  if (isIgnored) {
    if ((await stop()).ok) store.notify(`No longer ignoring ${name}.`);
    return;
  }
  // Not every stored post is shown: some are only remembered for a new prompt.
  const countShown = () => store.study.places.filter((place) => place !== IGNORED && place !== PLACE.NOWHERE).length;
  const before = countShown();
  if (!(await store.change({ type: 'ignore', list, value })).ok) return;
  const hidden = before - countShown();
  const all = list === 'authors' ? `everybody called ${name}` : name;
  store.notify(`Ignoring ${all}. ${hidden ? `${counted(hidden, 'post')} ${hidden === 1 ? 'is' : 'are'} hidden.` : 'None of your posts had to be hidden.'}`, { label: 'Undo', run: stop }, UNDO_SECONDS);
}
