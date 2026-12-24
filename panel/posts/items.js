/** What stands in the list of posts, from top to bottom. Pure. */
import { startOfDay } from '../format.js';

/** @typedef {import('../view.js').PanelPost} PanelPost */
/** @typedef {import('../view.js').View} View */

/** The lists of a View. @typedef {'list'|'possible'|'earlier'} Group */

/** `room`: see roomOf(). It is number `number` of the `of` posts in its list. @typedef {{ kind: 'post', key: number, post: PanelPost, position: number, room: number, group: Group, number: number, of: number }} PostItem */
/** @typedef {{ kind: 'day', key: string, at: number }} DayItem */
/** Opens a list that is closed at first. `passing`: so many of its posts are only kept for a while. @typedef {{ kind: 'group', key: string, group: Group, size: number, passing: number }} GroupItem */
/** The posts of a list that can be removed together, and how many of it stay. @typedef {{ kind: 'remove', key: string, rows: number[], favourites: number, kept: number }} RemoveItem */
/** @typedef {{ kind: 'empty', key: string }} EmptyItem */
/** Everything but a post has a line of its own. A key names the same thing for as long as it exists. @typedef {PostItem|DayItem|GroupItem|RemoveItem|EmptyItem} Item */

/**
 * @param {PanelPost[]} posts   by position
 * @param {View} view
 * @param {{ byDay: boolean, opened: ReadonlySet<Item['key']> }} choices   `opened`: names of the lists that are open
 * @returns {Item[]}
 */
export function itemsOf(posts, view, { byDay, opened }) {
  /** @type {Item[]} */
  const items = [];
  if (!view.list.length) items.push({ kind: 'empty', key: 'empty' });
  addPosts(items, posts, view.list, 'list', byDay);
  for (const group of /** @type {const} */ (['possible', 'earlier'])) {
    if (!view[group].length) continue;
    items.push({ kind: 'group', key: group, group, size: view[group].length, passing: view[group].filter((position) => !posts[position].collected).length });
    if (opened.has(group)) addPosts(items, posts, view[group], group, false);
  }
  return items;
}

/** @param {Item[]} items @param {PanelPost[]} posts @param {number[]} positions @param {Group} group @param {boolean} byDay */
function addPosts(items, posts, positions, group, byDay) {
  /** @type {RemoveItem} */
  const remove = { kind: 'remove', key: `remove ${group}`, rows: [], favourites: 0, kept: 0 };
  let day = Infinity;
  positions.forEach((position, i) => {
    const post = posts[position];
    const start = byDay && post.at < day ? startOfDay(post.at) : NaN;
    if (start < day) { // not for a time that is none
      day = start;
      items.push({ kind: 'day', key: `day ${day}`, at: day });
    }
    items.push({ kind: 'post', key: post.row, post, position, room: roomOf(post), group, number: i + 1, of: positions.length });
    if (post.favourite) remove.favourites++;
    else if (post.kept) remove.kept++;
    else remove.rows.push(post.row);
  });
  if (remove.rows.length) items.push(remove);
}

/** Characters in an average line of a card, and how much of a text is looked at: a closed card shows four lines. */
const LINE = 45;
const BEGINNING = 500;

/** @type {WeakMap<PanelPost, number>} */
const rooms = new WeakMap();

/** How much room the beginning of a text needs, in characters: every paragraph fills whole lines. @param {PanelPost} post */
function roomOf(post) {
  let room = rooms.get(post);
  if (room === undefined) {
    room = 0;
    for (const paragraph of post.text.slice(0, BEGINNING).split(/\n+/)) room += Math.ceil(paragraph.length / LINE) * LINE;
    rooms.set(post, room);
  }
  return room;
}
