/** The posts that were collected: search and filters, the list, and what can be done with it. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { UNDO_SECONDS } from '../../lib/messages.js';
import { count, counted, dayOf, timeAgo } from '../format.js';
import { removePost, removePosts } from '../posts/actions.js';
import { Card } from '../posts/Card.jsx';
import { Empty } from '../posts/Empty.jsx';
import { factsOf } from '../posts/facts.js';
import { Filters } from '../posts/Filters.jsx';
import { itemsOf } from '../posts/items.js';
import { List } from '../posts/List.jsx';
import { Button, Dialog, Guard, Icon } from '../ui.jsx';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../posts/items.js').Item} Item */

/** @param {import('../App.jsx').PageProps} props */
export function PostsPage({ store, isShown, show }) {
  const { view, study } = store; // first: this may correct the choices
  const { choices } = store;
  const now = useNow(isShown);
  /** Posts whose text is shown in full, and the lists under the main one that are open. */
  const [opened, setOpened] = useState(/** @type {ReadonlySet<Item['key']>} */ (new Set()));
  const [toRemove, setToRemove] = useState(/** @type {import('../posts/items.js').RemoveItem|undefined} */ (undefined));

  const byDay = choices.prompt === null || choices.order === 'newest';
  const items = useMemo(() => itemsOf(study.posts, view, { byDay, opened }), [view, opened]);
  const toggle = (/** @type {Item['key']} */ key) => setOpened((before) => {
    const after = new Set(before);
    if (!after.delete(key)) after.add(key);
    return after;
  });

  /** @param {Item} item @param {boolean} isStop */
  const draw = (item, isStop) => {
    switch (item.kind) {
      case 'post': return (
        <Guard again={item.post} instead={<BrokenPost store={store} post={item.post} isStop={isStop} />}>
          <Post store={store} item={item} now={now} isOpen={opened.has(item.key)} isStop={isStop} onToggle={() => toggle(item.key)} />
        </Guard>
      );
      case 'day': return <h2 class="day">{dayOf(item.at, now)}</h2>;
      case 'group': return <GroupButton item={item} isOpen={opened.has(item.key)} onToggle={() => toggle(item.key)} />;
      case 'remove': return <Button icon="trash" onClick={() => setToRemove(item)}>{removeTitle(item)}</Button>;
      default: return <Empty store={store} show={show} />;
    }
  };

  return (
    <>
      <List items={items} subject={choices} draw={draw} above={(enter) => <Filters store={store} isShown={isShown} onLeave={enter} />} />
      {toRemove && (
        <Dialog title={`${removeTitle(toRemove)}?`} confirm="Remove" danger onConfirm={() => removePosts(store, toRemove.rows, `Removed ${counted(toRemove.rows.length, 'post')}.`)} onClose={() => setToRemove(undefined)}>
          <p>{whatStays(toRemove)} You can undo it for {UNDO_SECONDS} seconds.</p>
        </Dialog>
      )}
    </>
  );
}

/**
 * A post with everything that is said about it.
 * @param {{ store: Store, item: import('../posts/items.js').PostItem, now: number, isOpen: boolean, isStop: boolean, onToggle: () => void }} props
 */
const Post = ({ store, item, now, ...rest }) => <Card store={store} item={item} facts={factsOf(store, item)} time={timeAgo(item.post.at, now)} {...rest} />;

/** One damaged post does not take the page with it. @param {{ store: Store, post: import('../view.js').PanelPost, isStop: boolean }} props */
const BrokenPost = ({ store, post, isStop }) => (
  <article class="card" tabIndex={isStop ? 0 : -1} aria-label="Post that cannot be shown">
    <p>This post cannot be shown. The others are not affected. You can leave it here or remove it.</p>
    <div><Button icon="trash" tabIndex={isStop ? 0 : -1} onClick={() => removePost(store, post)}>Remove it</Button></div>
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

/** Opens and closes one of the lists under the main one. @param {{ item: import('../posts/items.js').GroupItem, isOpen: boolean, onToggle: () => void }} props */
const GroupButton = ({ item: { group, size }, isOpen, onToggle }) => (
  <div class="group">
    <button type="button" aria-expanded={isOpen} onClick={onToggle}>
      <Icon name={isOpen ? 'up' : 'down'} size={14} />
      <span>{group === 'possible' ? `Possible matches (${count(size)})` : `${count(size)} collected earlier no longer ${size === 1 ? 'matches' : 'match'} your prompts`}</span>
      <span class="group-action">{isOpen ? 'Hide' : 'Show'}</span>
    </button>
    {group === 'possible' && <p>These may match. The model is not sure about them.</p>}
  </div>
);

/** @param {import('../posts/items.js').RemoveItem} item */
const removeTitle = ({ rows: { length } }) => (length === 1 ? 'Remove this post' : `Remove these ${counted(length, 'post')}`);

/** @param {import('../posts/items.js').RemoveItem} item */
function whatStays({ favourites, kept }) {
  const stays = [favourites && counted(favourites, 'favourite'), kept && `${counted(kept, 'post')} you keep`].filter(Boolean);
  return stays.length ? `${stays.join(' and ')} ${favourites + kept === 1 ? 'stays' : 'stay'}.` : 'Only the posts listed here are removed.';
}
