/** What is neither collected nor shown: five lists of the person's own. */
import { useMemo, useState } from 'preact/hooks';
import { TOPICS, topicName } from '../../lib/matching/topics.js';
import { UNDO_SECONDS } from '../../lib/messages.js';
import { foldText } from '../../lib/text.js';
import { count, counted } from '../format.js';
import { Button, Icon, IconButton, Menu } from '../ui.jsx';
import { changeAndShow } from './change.js';
import { readAuthor, readLink, readSite, readWord } from './entries.js';
import { countHidden, hiddenPosts } from './hidden.js';
import { Fold, Section, TextForm } from './parts.jsx';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {keyof import('../../lib/settings/settings.js').Ignored} ListName */

/** Entries of a long list that are drawn at once. */
const SHOWN = 20;

/** @type {{ list: ListName, title: string, label: string, placeholder: string, help: string, read: (text: string) => import('./entries.js').Entry }[]} */
const TEXT_LISTS = [
  { list: 'authors', title: 'Authors', label: 'Ignore an author', placeholder: 'Jane Example', help: 'The whole name, as it stands above the posts.', read: readAuthor },
  { list: 'sites', title: 'Sites', label: 'Ignore a site', placeholder: 'example.com', help: 'Its posts are hidden too. To only stop reading a site, switch it off above.', read: readSite },
  { list: 'words', title: 'Words', label: 'Ignore a word or phrase', placeholder: 'giveaway', help: 'Only whole words count: “art” does not hide “start”.', read: readWord },
  { list: 'links', title: 'Links', label: 'Ignore a link', placeholder: 'https://example.com/jane', help: 'The address of a post, a person or a page. Everything below it is ignored too.', read: readLink }
];

/** @param {{ store: Store }} props */
export const IgnoreLists = ({ store }) => (
  <Section title="Ignored" intro="What is on these lists is not collected any more, and hidden where you have it already. Favourites and posts you kept always stay.">
    {TEXT_LISTS.map(({ read, label, placeholder, help, ...list }) => (
      <IgnoreList key={list.list} store={store} {...list}>
        {(ignore, search) => <TextForm label={label} button="Add" placeholder={placeholder} help={help} submit={async (text) => {
          const { value, problem } = read(text);
          return value ? ignore(value) : problem;
        }} onType={search} />}
      </IgnoreList>
    ))}
    <IgnoreList store={store} list="topics" title="Topics" nameOf={topicName}>
      {(ignore) => <TopicPicker store={store} ignore={ignore} />}
    </IgnoreList>
  </Section>
);

/**
 * One list: what adds an entry, then the entries, the newest first.
 * @param {object} props
 * @param {Store} props.store
 * @param {ListName} props.list
 * @param {string} props.title
 * @param {(value: string) => string} [props.nameOf]
 * @param {(ignore: (value: string) => Promise<string|undefined>, search: (text: string) => void) => import('./parts.jsx').Children} props.children
 *   what adds an entry; `search` narrows a long list to the entries with these words
 */
function IgnoreList({ store, list, title, nameOf = (value) => value, children }) {
  const { study } = store;
  const { ignored, hiddenTopics } = store.settings;
  const entries = ignored[list];
  const [wanted, setWanted] = useState('');
  const [limit, setLimit] = useState(SHOWN);
  const hidden = useMemo(() => (entries.length ? countHidden(study, ignored, list) : 0), [study]);
  const isSearchable = entries.length > SHOWN && list !== 'topics';
  const found = isSearchable ? entries.filter((entry) => foldText(entry).includes(foldText(wanted))) : entries;

  /** @param {string} value @returns {Promise<string|undefined>} why it was not added */
  const ignore = async (value) => {
    const before = hiddenPosts(store.study).length;
    const answer = await changeAndShow(store, { type: 'ignore', list, value });
    if (!answer.ok) return answer.error;
    if (answer.settings.ignored[list].length === entries.length) return `“${nameOf(value)}” is on this list already.`;
    const more = hiddenPosts(store.study).length - before;
    store.notify(`Ignoring “${nameOf(value)}”. ${more > 0 ? `${counted(more, 'post is', 'posts are')} hidden by that.` : 'None of your posts had to be hidden.'}`, { label: 'Undo', run: () => store.change({ type: 'stop-ignoring', list, value }) }, UNDO_SECONDS);
  };
  /** @param {string} value */
  const stop = async (value) => {
    const before = hiddenPosts(store.study).length;
    if (!(await changeAndShow(store, { type: 'stop-ignoring', list, value })).ok) return;
    const back = before - hiddenPosts(store.study).length;
    store.notify(`No longer ignoring “${nameOf(value)}”.${back > 0 ? ` ${counted(back, 'post is', 'posts are')} back.` : ''}`, { label: 'Undo', run: () => store.change({ type: 'ignore', list, value }) }, UNDO_SECONDS);
  };

  return (
    <Fold level="h3" title={title} summary={entries.length ? `${count(entries.length)} · hides ${hidden ? counted(hidden, 'post') : 'nothing now'}` : 'none'}>
      {children(ignore, setWanted)}
      {isSearchable && <p class="quiet">To find an entry of this list, type a part of it above.</p>}
      <ul>
        {found.toReversed().slice(0, limit).map((entry) => (
          <li key={entry} class="entry">
            <span>{nameOf(entry)}{list === 'topics' && hiddenTopics.includes(entry) && <span class="quiet"> hides nothing while it is switched off under Topics</span>}</span>
            <IconButton icon="close" label={`Stop ignoring ${nameOf(entry)}`} onClick={() => stop(entry)} />
          </li>
        ))}
      </ul>
      {found.length > limit && <Button onClick={() => setLimit(limit + 50)}>Show more of {counted(found.length, 'entry', 'entries')}</Button>}
      {isSearchable && !found.length && <p class="quiet">Nothing on this list contains “{wanted}”.</p>}
    </Fold>
  );
}

/** @param {{ store: Store, ignore: (value: string) => void }} props */
function TopicPicker({ store, ignore }) {
  const { ignored, hiddenTopics } = store.settings;
  const items = TOPICS.filter(({ id }) => !ignored.topics.includes(id) && !hiddenTopics.includes(id)).map(({ id, name }) => ({ id, label: name }));
  return (
    <div class="text-form">
      <Menu label="Ignore a topic" class="button button-plain" items={items} disabled={!items.length} onPick={ignore}>
        Ignore a topic <Icon name="down" size={14} />
      </Menu>
      <p class="quiet">A topic is only a guess: such posts are still collected, and one that matches a prompt is still shown.</p>
    </div>
  );
}
