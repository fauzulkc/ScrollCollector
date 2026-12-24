/** How close a post must be to a prompt, as three choices that say what each of them does before it is made. */
import { useEffect, useState } from 'preact/hooks';
import { collectingPrompts } from '../../lib/matching/matching.js';
import { STRICTNESS } from '../../lib/settings/settings.js';
import { counted } from '../format.js';
import { listOf, studyAfter } from './finds.js';

const NAMES = { fewer: 'Fewer matches', balanced: 'Balanced', more: 'More matches' };

/** @param {typeof STRICTNESS[number]} value @returns {import('../../lib/settings/changes.js').Change} */
const choosing = (value) => ({ type: 'set', name: 'strictness', value });

/** @param {{ store: import('../store.js').Store }} props */
export function Strictness({ store }) {
  const { settings, study } = store;
  const hasNumbers = store.posts.length > 0 && collectingPrompts(settings).length > 0; // otherwise every choice lists the same
  const [listed, setListed] = useState(/** @type {string[]} */ ([]));
  useEffect(() => {
    if (!hasNumbers) return;
    // Every choice is one more look through all posts, so this waits until the page is drawn.
    const soon = setTimeout(() => setListed(STRICTNESS.map((value) => counted(listOf(value === settings.strictness ? study : studyAfter(store, choosing(value))).all, 'post'))));
    return () => clearTimeout(soon);
  }, [study]);
  return (
    <fieldset class="strictness">
      <legend>How strict</legend>
      <p class="quiet">How close a post must be to your words{hasNumbers && ', and how many posts your list has then'}.</p>
      <div class="strictness-choices">
        {STRICTNESS.map((value, i) => (
          <label key={value}>
            <input type="radio" name="strictness" class="visually-hidden" checked={settings.strictness === value} onChange={() => store.change(choosing(value))} />
            <span>{NAMES[value]}</span>
            {hasNumbers && <span class="strictness-count">{listed[i]}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
