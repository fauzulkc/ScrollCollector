/** Which posts are taken from a page that is read, and the topics that are put on them. */
import { TOPICS } from '../../lib/matching/topics.js';
import { MAXIMUM_UNCOLLECTED, UNCOLLECTED_DAYS } from '../../lib/collection/limits.js';
import { count } from '../format.js';
import { Switch } from '../ui.jsx';
import { Fold, Section, Setting } from './parts.jsx';

/** @typedef {import('../store.js').Store} Store */

/** @param {{ store: Store }} props */
export function Collecting({ store }) {
  const { collectAds, rememberSkipped } = store.settings;
  return (
    <Section title="What is collected" intro="Posts that match one of your prompts. As long as no prompt collects, every post you scroll past.">
      <Setting label="Promoted posts" checked={collectAds} onChange={(value) => store.change({ type: 'set', name: 'collectAds', value })} note="Posts that a site marks as promoted, sponsored or an ad." />
      <Setting
        label={`Remember posts that match nothing, for ${UNCOLLECTED_DAYS} days`}
        checked={rememberSkipped}
        onChange={(value) => store.change({ type: 'set', name: 'rememberSkipped', value })}
        note={`So that a new prompt can find them. They stay on this computer, the newest ${count(MAXIMUM_UNCOLLECTED)} at most, and are deleted when you switch this off.`}
      />
    </Section>
  );
}

/** @param {{ store: Store }} props */
export function Topics({ store }) {
  const { hiddenTopics } = store.settings;
  return (
    <section class="settings-section">
      <Fold level="h2" title="Topics" summary={`${TOPICS.length - hiddenTopics.length} of ${TOPICS.length} switched on`}>
        <p class="quiet">Topics are labels. They never decide what is collected. To hide the posts of a topic, leave it on and ignore it above.</p>
        <ul class="topics">
          {TOPICS.map(({ id, name }) => (
            <li key={id}><Switch label={name} showLabel checked={!hiddenTopics.includes(id)} onChange={(shown) => store.change({ type: 'show-topic', topic: id, shown })} /></li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}
