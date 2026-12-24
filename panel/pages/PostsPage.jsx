/** The posts that were collected: search and filters, the list, and what can be done with it. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BAND } from '../../lib/matching/matching.js';
import { UNDO_SECONDS } from '../../lib/messages.js';
import { count, counted, dayOf, timeAgo } from '../format.js';
import { whatPasses } from '../limits.js';
import { removePost, removePosts } from '../posts/actions.js';
import { Card } from '../posts/Card.jsx';
import { Empty } from '../posts/Empty.jsx';
import { factsOf } from '../posts/facts.js';
import { Filters } from '../posts/Filters.jsx';
import { itemsOf } from '../posts/items.js';
import { List } from '../posts/List.jsx';
import { whyNobodyIsAsked } from '../settings/opinion-words.js';
import { Button, Dialog, Guard, Icon } from '../ui.jsx';
import { matchesOf } from '../view.js';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../posts/actions.js').ListPage} ListPage */
/** @typedef {import('../posts/items.js').Item} Item */

/** @param {import('../App.jsx').PageProps} props */
export function PostsPage({ store, isShown, show }) {
  const { view, study } = store; // first: this may correct the choices
  const { choices } = store;
  const now = useNow(isShown);
  /** Posts whose text is shown in full, and the lists under the main one that are open. */
  const [opened, setOpened] = useState(/** @type {ReadonlySet<Item['key']>} */ (new Set()));
  const [toRemove, setToRemove] = useState(/** @type {import('../posts/items.js').RemoveItem|undefined} */ (undefined));
  const [said, setSaid] = useState('');
  const list = useRef(/** @type {List|null} */ (null));
  const isInFront = useRef(isShown);
  isInFront.current = isShown;
  const page = useMemo(() => /** @type {ListPage} */ ({
    // Nothing on a page that is not shown is read out. The same words are only read again when something has changed.
    say: (text) => (isInFront.current ? setSaid((before) => (before === text ? `${text}\u00a0` : text)) : store.notify(text)),
    goTo: (rows) => list.current?.show(rows)
  }), [store]);

  const byDay = choices.prompt === null || choices.order === 'newest';
  const items = useMemo(() => itemsOf(study.posts, view, { byDay, opened }), [view, opened]);
  const toggle = (/** @type {Item['key']} */ key) => setOpened((before) => {
    const after = new Set(before);
    if (!after.delete(key)) after.add(key);
    return after;
  });

  /** Opens one of the lists under the main one and goes there. @param {import('../posts/items.js').Group} group */
  const goBelow = (group) => {
    setOpened((before) => new Set(before).add(group));
    list.current?.begin(group);
  };
  const closeQuestion = () => {
    setToRemove(undefined);
    // The browser has given the focus back to the button, unless another window has removed the posts in the meantime.
    if (!list.current?.hasFocus) list.current?.enter();
  };

  /** @param {Item} item @param {boolean} isStop */
  const draw = (item, isStop) => {
    switch (item.kind) {
      case 'post': return (
        <Guard again={item.post} instead={<BrokenPost store={store} page={page} post={item.post} isStop={isStop} />}>
          <Post store={store} page={page} item={item} now={now} isOpen={opened.has(item.key)} isStop={isStop} onToggle={() => toggle(item.key)} />
        </Guard>
      );
      case 'day': return <h2 class="day">{dayOf(item.at, now)}</h2>;
      case 'group': return <GroupButton item={item} isOpen={opened.has(item.key)} whyNobodyIsAsked={whyNobodyIsAsked(store.status, store.settings)} onToggle={() => toggle(item.key)} />;
      case 'remove': return <Button icon="trash" onClick={() => setToRemove(item)}>{removeTitle(item)}</Button>;
      default: return <Empty store={store} show={show} />;
    }
  };

  return (
    <>
      <List handle={list} items={items} subject={choices} draw={draw} above={(enter) => <Filters store={store} isShown={isShown} onLeave={enter} onGoBelow={goBelow} />} />
      <p class="visually-hidden" role="status">{said}</p>
      {toRemove && (
        <Dialog title={`${removeTitle(toRemove)}?`} confirm="Remove" danger onConfirm={() => removePosts(store, page, toRemove.rows)} onClose={closeQuestion}>
          <p>{[whatElseGoes(store, toRemove), whatStays(toRemove)].filter(Boolean).join(' ') || 'Only the posts listed here are removed.'} You can undo it for {UNDO_SECONDS} seconds.</p>
        </Dialog>
      )}
    </>
  );
}

/**
 * A post with everything that is said about it.
 * @param {{ store: Store, page: ListPage, item: import('../posts/items.js').PostItem, now: number, isOpen: boolean, isStop: boolean, onToggle: () => void }} props
 */
const Post = ({ store, item, now, ...rest }) => <Card store={store} item={item} facts={factsOf(store, item)} time={timeAgo(item.post.at, now)} {...rest} />;

/** One damaged post does not take the page with it. @param {{ store: Store, page: ListPage, post: import('../view.js').PanelPost, isStop: boolean }} props */
const BrokenPost = ({ store, page, post, isStop }) => (
  <article class="card" tabIndex={isStop ? 0 : -1} aria-label="Post that cannot be shown">
    <p>This post cannot be shown. The others are not affected. You can leave it here or remove it.</p>
    <div><Button icon="trash" tabIndex={isStop ? 0 : -1} onClick={() => removePost(store, page, post)}>Remove it</Button></div>
  </article>
);

/** The time, once a minute while somebody can see it. @param {boolean} isShown */
function useNow(isShown) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isShown) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [isShown]);
  return now;
}

/** Opens and closes one of the lists under the main one. @param {{ item: import('../posts/items.js').GroupItem, isOpen: boolean, whyNobodyIsAsked: string, onToggle: () => void }} props */
const GroupButton = ({ item: { group, size, passing }, isOpen, whyNobodyIsAsked, onToggle }) => (
  <div class="group">
    <button type="button" aria-expanded={isOpen} onClick={onToggle}>
      <Icon name={isOpen ? 'up' : 'down'} size={14} />
      <span>{group === 'possible' ? `Possible matches (${count(size)})` : `${count(size)} collected earlier no longer ${size === 1 ? 'matches' : 'match'} your prompts`}</span>
      <span class="group-action">{isOpen ? 'Hide' : 'Show'}</span>
    </button>
    {group === 'possible' && <p>The model is not sure about {size === 1 ? 'this one' : 'these'}. {whatPasses(size, passing)} {whyNobodyIsAsked}</p>}
  </div>
);

/** @param {import('../posts/items.js').RemoveItem} item */
const removeTitle = ({ rows: { length } }) => (length === 1 ? 'Remove this post' : `Remove these ${counted(length, 'post')}`);

/** @param {import('../posts/items.js').RemoveItem} item */
function whatStays({ favourites, kept }) {
  const stays = [favourites && counted(favourites, 'favourite'), kept && `${counted(kept, 'post')} you keep`].filter(Boolean);
  return stays.length ? `${stays.join(' and ')} ${favourites + kept === 1 ? 'stays' : 'stay'}.` : '';
}

/** Somebody who empties the list of one prompt may not think of the others. @param {Store} store @param {import('../posts/items.js').RemoveItem} item */
function whatElseGoes({ study, positions, choices }, { rows }) {
  if (choices.prompt === null) return '';
  const isElsewhere = (/** @type {number|undefined} */ position) => position !== undefined && matchesOf(study, position).some(({ prompt, band }) => band === BAND.MATCH && prompt.id !== choices.prompt);
  const others = rows.filter((row) => isElsewhere(positions.get(row))).length;
  if (!others) return '';
  const them = others < rows.length ? `${count(others)} of them ${others === 1 ? 'is' : 'are'}` : others === 1 ? 'It is' : 'All of them are';
  return `${them} also listed under ${others === 1 ? 'another prompt, and goes' : 'other prompts, and go'} there too.`;
}
