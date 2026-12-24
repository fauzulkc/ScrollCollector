/** What stands above the list of posts: search, prompts and filters (docs/DESIGN.md D-10). */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { collectingPrompts } from '../../lib/matching/matching.js';
import { topicName } from '../../lib/matching/topics.js';
import { obstacleTo } from '../collecting.js';
import { count, counted, listed, promptColour, promptName, siteName } from '../format.js';
import { littleRoom } from '../limits.js';
import { Icon, isTyping, Menu, stepInRow } from '../ui.jsx';
import { arrange, NO_CHOICES, NO_TOPIC } from '../view.js';
import { AuthorMenu } from './AuthorMenu.jsx';
import { hasFilters, NO_FILTERS } from './choices.js';

/** @typedef {import('../store.js').Store} Store */

/**
 * @param {{ store: Store, isShown: boolean, onLeave: () => void, onGoBelow: (group: 'possible'|'earlier') => void }} props
 *   `onLeave`: the person goes on to the list; `onGoBelow`: to one of the lists under it
 */
export function Filters({ store, isShown, onLeave, onGoBelow }) {
  const { view, study, choices, posts } = store;
  // Read out after a choice, not whenever a post arrives.
  const found = useMemo(() => counted(view.list.length, 'post'), [choices]);
  // The study is another one when posts come or go. While somebody types, it is the same.
  const room = useMemo(() => littleRoom(posts.filter((post) => post.collected).length), [study]);
  return (
    <div class="filters" onKeyDown={({ key }) => { if (key === 'Escape') onLeave(); }}>
      {posts.length > 0 && <SearchBox store={store} isShown={isShown} onLeave={onLeave} />}
      <Prompts store={store} />
      {posts.length > 0 && <FilterLine store={store} />}
      {room !== '' && <p>{room}</p>}
      <ListsBelow view={view} onGo={onGoBelow} />
      <p class="visually-hidden" role="status">{found}</p>
    </div>
  );
}

/** Says that there is more under the list, and leads there. @param {{ view: import('../view.js').View, onGo: (group: 'possible'|'earlier') => void }} props */
function ListsBelow({ view: { possible, earlier }, onGo }) {
  if (!possible.length && !earlier.length) return null;
  return (
    <div class="lists-below" role="group" aria-label="Below the list">
      {possible.length > 0 && <button type="button" title="Go to them, below the list" onClick={() => onGo('possible')}>{counted(possible.length, 'possible match', 'possible matches')}</button>}
      {earlier.length > 0 && <button type="button" title="Go to them, below the list" onClick={() => onGo('earlier')}>{count(earlier.length)} collected earlier</button>}
    </div>
  );
}

/** @param {{ store: Store, isShown: boolean, onLeave: () => void }} props */
function SearchBox({ store, isShown, onLeave }) {
  const field = useRef(/** @type {HTMLInputElement|null} */ (null));
  const { words } = store.choices;
  // The first search prepares the text of every post, a tenth of a second for 10,000. Better now than after the first key.
  const prepare = () => { arrange(store.study, { ...NO_CHOICES, words: 'a' }); };

  useEffect(() => {
    if (!isShown) return undefined;
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isShown]);

  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && words) store.choose({ words: '' });
    else if (event.key === 'Enter' || event.key === 'ArrowDown') onLeave();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div class="search">
      <Icon name="search" size={14} />
      <input ref={field} class="field" type="search" placeholder="Search posts, authors, sites" aria-label="Search posts, authors and sites" aria-keyshortcuts="/" value={words} onFocus={prepare} onInput={({ currentTarget }) => store.choose({ words: currentTarget.value })} onKeyDown={onKeyDown} />
      {words === '' && <kbd aria-hidden="true">/</kbd>}
    </div>
  );
}

/** So much of the pills beside the chosen one can be seen as well, in pixels. */
const BESIDE = 24;

/** Moves the row of pills until the chosen one is in view: its beginning, when it is wider than the row. @param {HTMLElement} row */
function showChosen(row) {
  const chosen = row.querySelector('[aria-pressed="true"]');
  if (!chosen) return;
  const [frame, box] = [row, chosen].map((element) => element.getBoundingClientRect());
  const air = Math.max(0, Math.min(BESIDE, (frame.width - box.width) / 2));
  const before = box.left - air - frame.left;
  const beyond = box.right + air - frame.right;
  if (before < 0 || beyond > 0) row.scrollLeft += before < 0 ? before : Math.min(before, beyond);
}

/** One pill for every prompt that is switched on, and which of them collect. @param {{ store: Store }} props */
function Prompts({ store }) {
  const { settings, view, study, choices } = store;
  const prompts = settings.prompts.filter((prompt) => prompt.enabled);
  const collecting = obstacleTo(store) ? '' : listed(collectingPrompts(settings).map(promptName));
  const row = useRef(/** @type {HTMLDivElement|null} */ (null));

  // Not whenever something is drawn: a person may be looking through the row while posts arrive.
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return undefined;
    // It is called when the row is there, when its page is shown again, and when the panel changes its width.
    const observer = new ResizeObserver(() => showChosen(element));
    observer.observe(element);
    return () => observer.disconnect();
  }, [choices.prompt, settings.prompts]);

  // Another window can take away the pill that has the focus, or change its prompt, which the model reads first.
  const hadFocus = row.current?.contains(document.activeElement);
  useLayoutEffect(() => {
    const pill = /** @type {HTMLButtonElement|null} */ (document.activeElement);
    if (hadFocus && row.current && (!row.current.contains(pill) || pill?.disabled)) row.current.querySelector('button')?.focus();
  });

  if (!prompts.length) return null;
  return (
    <>
      <div ref={row} class="pills" role="toolbar" aria-label="Prompts" onKeyDown={stepInRow}>
        <button type="button" class="pill" aria-pressed={choices.prompt === null} tabIndex={choices.prompt === null ? 0 : -1} onClick={() => store.choose({ prompt: null })}>All <b>{count(view.all)}</b></button>
        {prompts.map((prompt) => {
          const { id, collects } = prompt;
          const name = promptName(prompt);
          const isRead = study.judged.has(id);
          const isChosen = choices.prompt === id;
          return (
            <button
              key={id}
              type="button"
              class="pill"
              aria-pressed={isChosen}
              disabled={!isRead}
              tabIndex={isChosen ? 0 : -1}
              title={`${name}${isRead ? '' : ' (the model has not read this prompt yet)'}${collects ? '' : ' (only sorts what other prompts collect)'}`}
              style={{ '--colour': promptColour(settings.prompts.indexOf(prompt)) }}
              onClick={() => store.choose({ prompt: isChosen ? null : id })}
            >
              <span class="prompt-dot" />
              <span class="prompt-name">{name}</span>
              {isRead && <b>{count(view.prompts.get(id) ?? 0)}</b>}
              {!collects && <span class="only-sorts">only sorts</span>}
            </button>
          );
        })}
      </div>
      {collecting !== '' && <p class="collecting" title={`Collecting posts that match ${collecting}`}>Collecting posts that match {collecting}</p>}
    </>
  );
}

/** @param {{ store: Store }} props */
function FilterLine({ store }) {
  const { view, choices } = store;
  const favourites = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const nameOfTopic = (/** @type {string} */ topic) => (topic === NO_TOPIC ? 'No topic' : topicName(topic));
  const clear = () => {
    // The button goes away with the filters.
    favourites.current?.focus();
    store.choose(NO_FILTERS);
  };
  return (
    <div class="filter-line" role="group" aria-label="Filters">
      <button ref={favourites} type="button" class={`filter${choices.favourites ? ' is-active' : ''}`} aria-pressed={choices.favourites} aria-label={`Only favourites: ${count(view.favourites)}`} title="Only favourites" onClick={() => store.choose({ favourites: !choices.favourites })}>
        <Icon name="heart" size={13} filled={choices.favourites} /><span>{count(view.favourites)}</span>
      </button>
      <FilterMenu name="Topic" chosen={choices.topic} options={view.topics} nameOf={nameOfTopic} onChoose={(topic) => store.choose({ topic })} />
      <FilterMenu name="Site" chosen={choices.site} options={view.sites} nameOf={siteName} onChoose={(site) => store.choose({ site })} />
      <AuthorMenu store={store} />
      {choices.prompt !== null && (
        <Menu class="filter" label={`Order: ${choices.order === 'strongest' ? 'strongest match first' : 'newest first'}`} items={[{ id: 'strongest', label: 'Strongest match first', checked: choices.order === 'strongest' }, { id: 'newest', label: 'Newest first', checked: choices.order === 'newest' }]} onPick={(order) => store.choose({ order: /** @type {'strongest'|'newest'} */ (order) })}>
          <span>{choices.order === 'strongest' ? 'Strongest' : 'Newest'}</span><Icon name="down" size={12} />
        </Menu>
      )}
      {hasFilters(choices) && <button type="button" class="clear" onClick={clear}>Clear filters</button>}
    </div>
  );
}

/** @param {{ name: string, chosen: string|null, options: import('../view.js').Option[], nameOf: (value: string) => string, onChoose: (value: string|null) => void }} props */
function FilterMenu({ name, chosen, options, nameOf, onChoose }) {
  // What is chosen stays in the menu when nothing is left of it.
  const isLeft = chosen === null || options.some(({ value }) => value === chosen);
  const items = [
    { id: '', label: `Any ${name.toLowerCase()}`, checked: chosen === null },
    ...(isLeft ? options : [{ value: chosen, count: 0 }, ...options]).map(({ value, count: posts }) => ({ id: value, label: nameOf(value), count: posts, checked: value === chosen }))
  ];
  return (
    <Menu class="filter" label={chosen === null ? name : `${name}: ${nameOf(chosen)}`} active={chosen !== null} items={items} onPick={(picked) => onChoose(picked || null)}>
      <span>{chosen === null ? name : nameOf(chosen)}</span><Icon name="down" size={12} />
    </Menu>
  );
}
