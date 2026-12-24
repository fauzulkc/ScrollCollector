/** What is stored on this computer, how much of it, and how to get rid of it. */
import { useEffect, useState } from 'preact/hooks';
import { MESSAGE } from '../../lib/messages.js';
import { MAXIMUM_COLLECTED, MAXIMUM_UNCOLLECTED, OLDER_LIST_DAYS, UNCOLLECTED_DAYS } from '../../lib/collection/limits.js';
import { hasOlderList } from '../../lib/collection/older-data.js';
import { count, counted } from '../format.js';
import { Button, Dialog } from '../ui.jsx';
import { Section } from './parts.jsx';

/** @typedef {import('../store.js').Store} Store */

const NUMBER = new Intl.NumberFormat('en', { maximumSignificantDigits: 2 });

/** @param {{ store: Store, isShown: boolean, show: import('../App.jsx').PageProps['show'] }} props */
export function YourData({ store, isShown, show }) {
  const { posts } = store;
  const collected = posts.filter((post) => post.collected).length;
  const favourites = posts.filter((post) => post.favourite).length;
  const others = posts.length - collected;
  const [isAsking, setIsAsking] = useState(false);
  const [{ bytes, isOlderListThere }, setStored] = useState(/** @type {{ bytes?: number, isOlderListThere: boolean }} */ ({ isOlderListThere: false }));
  const look = async () => {
    const [{ usage }, isThere] = await Promise.all([navigator.storage.estimate(), hasOlderList(store.browser.storage.local)]);
    setStored({ bytes: usage, isOlderListThere: isThere });
  };
  useEffect(() => {
    if (isShown) look();
  }, [isShown, posts.length]);
  const erase = async () => {
    if (!(await store.command(MESSAGE.ERASE_EVERYTHING)).ok) return;
    store.notify('All posts were erased.');
    look();
  };

  return (
    <Section title="Your data">
      <p>{counted(collected, 'post')} of at most {count(MAXIMUM_COLLECTED)}{bytes !== undefined && `, about ${NUMBER.format(bytes / 1_000_000)} MB on this computer`}.</p>
      <p class="quiet">When it is full, posts that no prompt matches any more go first, then the oldest. Favourites and posts you kept always stay.</p>
      {others > 0 && <p class="quiet">{counted(others, 'possible match or remembered post is', 'possible matches and remembered posts are')} stored besides: the newest {count(MAXIMUM_UNCOLLECTED)} at most, for up to {UNCOLLECTED_DAYS} days.</p>}
      {isOlderListThere && <p class="quiet">The list of the last version is kept too, for {OLDER_LIST_DAYS} days after the update, in case you want to go back to it. What you remove here is removed there as well.</p>}
      <div class="actions">
        <Button icon="download" onClick={() => show('export')}>Export a copy</Button>
        <Button icon="trash" kind="danger" onClick={() => setIsAsking(true)}>Erase everything</Button>
      </div>
      {isAsking && (
        <Dialog title={posts.length ? `Erase ${counted(posts.length, 'post')}?` : 'Erase everything?'} confirm="Erase everything" danger onConfirm={erase} onClose={() => setIsAsking(false)}>
          <p>{favourites > 0 && `Your ${counted(favourites, 'favourite')} ${favourites === 1 ? 'is' : 'are'} among them. `}All pictures and second opinions go too{isOlderListThere && ', and so does the list of the last version'}. Your prompts, your settings and any saved key stay.</p>
          <p>This cannot be undone. Export a copy first if you may want the posts again.</p>
        </Dialog>
      )}
    </Section>
  );
}
