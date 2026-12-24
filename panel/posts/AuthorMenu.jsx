import { useId, useMemo, useRef, useState } from 'preact/hooks';
import { foldText } from '../../lib/text.js';
import { count, counted, siteName } from '../format.js';
import { Icon, Popup } from '../ui.jsx';

/** @typedef {import('../store.js').Store} Store */
/** @typedef {import('../view.js').Study} Study */

/** So many names are in the page; for the others the person types. */
const MOST_SHOWN = 100;

/** The filter for authors. There can be hundreds, so its menu has a field to type a part of the name. @param {{ store: Store }} props */
export function AuthorMenu({ store }) {
  const [isOpen, setOpen] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const { study, choices: { author } } = store;
  const name = useMemo(() => (author === null ? '' : study.posts[study.newestFirst.find((position) => study.authors[position] === author) ?? -1]?.author ?? ''), [study, author]);
  const label = author === null ? 'Author' : `Author: ${name}`;
  return (
    <>
      <button ref={button} type="button" class={`filter${author === null ? '' : ' is-active'}`} aria-haspopup="dialog" aria-expanded={isOpen} aria-label={label} title={label} onClick={() => setOpen(!isOpen)}>
        <span>{author === null ? 'Author' : name}</span><Icon name="down" size={12} />
      </button>
      {isOpen && <AuthorChoice store={store} beside={button} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The focus stays in the text field: Up and Down move a mark through the names, Enter chooses the marked one.
 * @param {{ store: Store, beside: import('preact').RefObject<HTMLButtonElement|null>, onClose: () => void }} props
 */
function AuthorChoice({ store, beside, onClose }) {
  const { study, view, choices } = store;
  const [text, setText] = useState('');
  const [marked, setMarked] = useState(0);
  const id = useId();
  const people = useMemo(() => peopleIn(study), [study]);

  const words = foldText(text).split(' ').filter(Boolean);
  const found = view.authors.map(({ value, count: posts }) => ({ value, posts, ...(people.get(value) ?? { name: value, site: '', words: '' }) })).filter((person) => words.every((word) => person.words.includes(word)));
  const lines = [...(words.length ? [] : [{ value: null, name: 'Any author', site: '', posts: undefined }]), ...found.slice(0, MOST_SHOWN)];

  /** @param {string|null} author */
  const pick = (author) => {
    onClose();
    store.choose({ author });
  };
  const mark = (/** @type {number} */ to) => {
    setMarked(to);
    document.getElementById(`${id}-${to}`)?.scrollIntoView({ block: 'nearest' });
  };
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'ArrowDown') mark(Math.min(marked + 1, lines.length - 1));
    else if (event.key === 'ArrowUp') mark(Math.max(marked - 1, 0));
    else if (event.key === 'Enter' && lines[marked]) pick(lines[marked].value);
    else return;
    event.preventDefault();
  };

  return (
    <Popup beside={beside} onClose={onClose} class="menu author-menu" role="dialog" aria-label="Choose an author" onKeyDown={onKeyDown}>
      <input class="field" type="text" autofocus role="combobox" aria-label="Find an author" placeholder="Find an author" aria-expanded="true" aria-controls={id} aria-activedescendant={lines[marked] && `${id}-${marked}`} value={text} onInput={({ currentTarget }) => { setText(currentTarget.value); setMarked(0); }} />
      <div class="author-list" id={id} role="listbox" aria-label="Authors" onMouseDown={(event) => event.preventDefault()}>
        {lines.map(({ value, name, site, posts }, i) => (
          <div key={value} id={`${id}-${i}`} class={`menu-item${i === marked ? ' is-marked' : ''}`} role="option" aria-selected={value === choices.author} onClick={() => pick(value)}>
            <span class="menu-label" dir="auto">{name}</span>
            {site !== '' && <span class="quiet">{siteName(site)}</span>}
            {posts !== undefined && <span class="menu-count">{count(posts)}</span>}
            {value === choices.author && <Icon name="check" size={14} />}
          </div>
        ))}
      </div>
      {!lines.length && <p class="menu-note">No author has this name.</p>}
      {found.length > MOST_SHOWN && <p class="menu-note">{counted(found.length - MOST_SHOWN, 'more author')}. Type a name to find them.</p>}
    </Popup>
  );
}

/** What the authors are called in their newest posts. @param {Study} study @returns {Map<string, { name: string, site: string, words: string }>} by key */
function peopleIn({ posts, authors, newestFirst }) {
  const people = new Map();
  for (const position of newestFirst) {
    const { author, site } = posts[position];
    if (!people.has(authors[position])) people.set(authors[position], { name: author, site, words: foldText(`${author} ${siteName(site)}`) });
  }
  return people;
}
