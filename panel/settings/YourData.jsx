/** What is stored on this computer, how much of it, and how to get rid of it. */
import { useEffect, useState } from 'preact/hooks';
import { MESSAGE } from '../../lib/messages.js';
import { MAXIMUM_COLLECTED, UNCOLLECTED_DAYS } from '../../lib/collection/limits.js';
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
  const bytes = useSpaceUsed(isShown, posts.length);
  const [isAsking, setIsAsking] = useState(false);
  const erase = async () => {
    if ((await store.command(MESSAGE.ERASE_EVERYTHING)).ok) store.notify('All posts were erased.');
  };

  return (
    <Section title="Your data">
      <p>{counted(collected, 'post')} of at most {count(MAXIMUM_COLLECTED)}{bytes !== undefined && `, about ${NUMBER.format(bytes / 1_000_000)} MB on this computer`}.</p>
      <p class="quiet">When it is full, posts that no prompt matches any more go first, then the oldest. Favourites and posts you kept always stay.</p>
      {others > 0 && <p class="quiet">{counted(others, 'possible match or remembered post is', 'possible matches and remembered posts are')} stored besides, for {UNCOLLECTED_DAYS} days.</p>}
      <div class="actions">
        <Button icon="download" onClick={() => show('export')}>Export a copy</Button>
        <Button icon="trash" kind="danger" onClick={() => setIsAsking(true)}>Erase everything</Button>
      </div>
      {isAsking && (
        <Dialog title={posts.length ? `Erase ${counted(posts.length, 'post')}?` : 'Erase everything?'} confirm="Erase everything" danger onConfirm={erase} onClose={() => setIsAsking(false)}>
          <p>{favourites > 0 && `Your ${counted(favourites, 'favourite')} ${favourites === 1 ? 'is' : 'are'} among them. `}All pictures and second opinions go too. Your prompts, your settings and any saved key stay.</p>
          <p>This cannot be undone. Export a copy first if you may want the posts again.</p>
        </Dialog>
      )}
    </Section>
  );
}

/** The space the extension takes, looked up again when the page is shown and when posts came or went. @param {boolean} isShown @param {number} posts */
function useSpaceUsed(isShown, posts) {
  const [bytes, setBytes] = useState(/** @type {number|undefined} */ (undefined));
  useEffect(() => {
    if (isShown) navigator.storage.estimate().then(({ usage }) => setBytes(usage));
  }, [isShown, posts]);
  return bytes;
}
