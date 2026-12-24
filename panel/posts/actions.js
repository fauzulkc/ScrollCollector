/** What a person can do with posts. Where something disappears from the list, a message says so and offers to take it back. */
import { PLACE } from '../../lib/matching/matching.js';
import { topicName } from '../../lib/matching/topics.js';
import { MESSAGE, UNDO_SECONDS } from '../../lib/messages.js';
import { counted } from '../format.js';
import { IGNORED } from '../view.js';
import { insideSentence } from './people.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../view.js').PanelPost} PanelPost */

/**
 * What an action needs of the page with the list.
 * @typedef {object} ListPage
 * @property {(text: string) => void} say      tells screen readers what everybody else can see
 * @property {(rows: number[]) => void} goTo   shows the first of these posts that is listed; it gets the focus if something in the list has it
 */

/** What takes longer is told while it lasts. In milliseconds. */
const A_MOMENT = 400;

/**
 * Asks the worker for something, and says what is going on if that takes long, until the panel shows the result.
 * @param {Store} store @param {string} meanwhile @param {string} type @param {object} fields @param {import('../store.js').Notice['action']} [again]
 */
async function ask(store, meanwhile, type, fields, again) {
  let notice = /** @type {number|void} */ (undefined);
  const timer = setTimeout(() => { notice = store.notify(meanwhile, undefined, Infinity); }, A_MOMENT);
  const answer = await store.command(type, fields, again);
  await store.last;
  clearTimeout(timer);
  if (typeof notice === 'number') store.dismiss(notice);
  return answer;
}

/**
 * The offer to take something back. The message with it goes away when it is pressed, so it is made again if that fails.
 * @param {Store} store @param {number} undo   the number the worker gave it @param {string} meanwhile @param {() => void} andThen
 */
function undoing(store, undo, meanwhile, andThen) {
  const offer = {
    label: 'Undo',
    run: async () => {
      if ((await ask(store, meanwhile, MESSAGE.UNDO, { undo }, offer)).ok) andThen();
    }
  };
  return offer;
}

/**
 * @param {Store} store @param {ListPage} page
 * @param {number[]} rows   in the order of the list
 * @param {string} [name]   of the only one
 */
export async function removePosts(store, page, rows, name) {
  const { ok, undo, removed } = await ask(store, `Removing ${counted(rows.length, 'post')}…`, MESSAGE.REMOVE_POSTS, { rows });
  // Another window may have been faster.
  if (!ok || !removed) return;
  const posts = counted(removed, 'post');
  store.notify(`Removed ${name ?? posts}.`, undoing(store, undo, `Bringing back ${posts}…`, () => {
    page.say(removed === 1 ? 'The post is back.' : `${posts} are back.`);
    page.goTo(rows);
  }), UNDO_SECONDS);
}

/** @param {PanelPost} post */
const nameOf = ({ author }) => (author ? `the post by ${insideSentence(author)}` : 'the post');

/** @param {Store} store @param {ListPage} page @param {PanelPost} post */
export const removePost = (store, page, post) => removePosts(store, page, [post.row], nameOf(post));

/** @param {Store} store @param {ListPage} page @param {PanelPost} post */
export const switchFavourite = (store, page, post) => (post.favourite
  ? mark(store, page, post, MESSAGE.SET_FAVOURITE, { favourite: false }, 'is no longer a favourite')
  : mark(store, page, post, MESSAGE.SET_FAVOURITE, { favourite: true }, 'is a favourite now', true));

/** @param {Store} store @param {ListPage} page @param {PanelPost} post */
export const switchKept = (store, page, post) => mark(store, page, post, MESSAGE.SET_KEPT, { kept: !post.kept }, post.kept ? 'is no longer kept' : 'is kept now');

/** @param {Store} store @param {ListPage} page @param {PanelPost} post @param {string|null} topic   null = the computed one */
export const setTopic = (store, page, post, topic) => mark(store, page, post, MESSAGE.SET_TOPIC, { topic }, topic ? `has the topic ${topicName(topic)} now` : 'gets its topic automatically again', true);

/** The list that shows a post right now, if any does. @param {Store} store @param {number} row */
const listWith = ({ view, posts }, row) => /** @type {const} */ (['list', 'possible', 'earlier']).find((name) => view[name].some((position) => posts[position].row === row));

/**
 * Changes one post. Where it then moves to another list or out of all of them, the message says so.
 * @param {Store} store @param {ListPage} page @param {PanelPost} post @param {string} type @param {object} fields
 * @param {string} change         what is true of it from now on
 * @param {boolean} [isVisible]   the card shows that well enough
 */
async function mark(store, page, post, type, fields, change, isVisible = false) {
  const rows = [post.row];
  const from = listWith(store, post.row);
  const { ok, undo } = await ask(store, 'Saving…', type, { rows, ...fields });
  if (!ok) return;
  const to = listWith(store, post.row);
  const hasMoved = to !== from;
  const name = nameOf(post);
  const said = `${name[0].toUpperCase()}${name.slice(1)} ${change}${hasMoved ? `, so it ${to === 'list' ? 'moved to your list' : 'left this list'}` : ''}.`;
  if (isVisible && !hasMoved) return page.say(said);
  store.notify(said, undoing(store, undo, 'Undoing…', () => {
    page.say('Undone.');
    if (hasMoved) page.goTo(rows);
  }), UNDO_SECONDS);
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

/** @param {Store} store @param {ListPage} page @param {import('./facts.js').Ignorable} ignorable */
export async function switchIgnored(store, page, { list, value, name, isIgnored }) {
  const stop = () => store.change({ type: 'stop-ignoring', list, value });
  // The list of authors knows names, not people.
  const all = list === 'authors' ? `everybody called ${insideSentence(value)}` : name;
  if (isIgnored) {
    if ((await stop()).ok) store.notify(`No longer ignoring ${all}.`);
    return;
  }
  // Not every stored post is shown: some are only remembered for a new prompt.
  const countShown = () => store.study.places.filter((place) => place !== IGNORED && place !== PLACE.NOWHERE).length;
  const before = countShown();
  if (!(await store.change({ type: 'ignore', list, value })).ok) return;
  const hidden = before - countShown();
  store.notify(`Ignoring ${all}. ${hidden ? `${counted(hidden, 'post')} ${hidden === 1 ? 'is' : 'are'} hidden.` : 'None of your posts had to be hidden.'}`, {
    label: 'Undo',
    run: async () => { if ((await stop()).ok) page.say(`No longer ignoring ${all}.`); }
  }, UNDO_SECONDS);
}
