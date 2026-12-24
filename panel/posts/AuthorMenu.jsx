import { useId, useMemo, useRef, useState } from 'preact/hooks';
import { foldForSearch } from '../../lib/text.js';
import { count, counted, siteName } from '../format.js';
import { Icon, Popup, useSteadyLines } from '../ui.jsx';
import { authorToChoose, keysNow } from '../view.js';
import { insideSentence, peopleIn } from './people.js';

/** @typedef {import('../store.js').Store} Store */

/** So many names are in the page; for the others the person types. */
const MOST_SHOWN = 100;

/** The filter for authors. There can be hundreds, so its menu has a field to type a part of the name. @param {{ store: Store }} props */
export function AuthorMenu({ store }) {
  const [isOpen, setOpen] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const { author } = store.choices;
  const label = author ? `Author: ${insideSentence(author.name)}` : 'Author';
  return (
    <>
      <button ref={button} type="button" class={`filter${author ? ' is-active' : ''}`} aria-haspopup="dialog" aria-expanded={isOpen} aria-label={label} title={label} onClick={() => setOpen(!isOpen)}>
        <span dir="auto">{author ? author.name : 'Author'}</span><Icon name="down" size={12} />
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
  const { study, view, choices: { author } } = store;
  const [text, setText] = useState('');
  /** The key of an author; '' = any. */
  const [marked, setMarked] = useState(/** @type {string|undefined} */ (undefined));
  const id = useId();
  const people = useMemo(() => peopleIn(study), [study]);

  const chosen = author ? keysNow(study, author) : new Set(['']);
  const options = view.authors.map(({ value, count: posts }) => ({ id: value, count: posts, .../** @type {import('./people.js').Person} */ (people.get(value)) }));
  // Who is chosen stays in the menu when nothing is left of them.
  if (author && !options.some((option) => chosen.has(option.id))) options.unshift({ id: author.keys[0], count: view.list.length, name: author.name, site: '', which: '', words: foldForSearch(author.name), ...people.get(author.keys[0]) });
  const all = useSteadyLines(options);

  const words = foldForSearch(text).split(' ').filter(Boolean);
  const found = all.filter((person) => words.every((word) => person.words.includes(word)));
  const lines = [...(words.length ? [] : [{ id: '', name: 'Any author', site: '', which: '', count: undefined }]), ...found.slice(0, MOST_SHOWN)];
  const at = Math.max(0, lines.findIndex((line) => line.id === marked));

  /** @param {string} key */
  const pick = (key) => {
    onClose();
    store.choose({ author: key ? authorToChoose(study, key) : null });
  };
  const mark = (/** @type {number} */ to) => {
    setMarked(lines[to]?.id);
    document.getElementById(`${id}-${to}`)?.scrollIntoView({ block: 'nearest' });
  };
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    event.stopPropagation();
    if (event.key === 'ArrowDown') mark(Math.min(at + 1, lines.length - 1));
    else if (event.key === 'ArrowUp') mark(Math.max(at - 1, 0));
    else if (event.key === 'Enter' && lines[at]) pick(lines[at].id);
    else return;
    event.preventDefault();
  };

  return (
    <Popup beside={beside} onClose={onClose} class="menu author-menu" role="dialog" aria-label="Choose an author" onKeyDown={onKeyDown}>
      <input class="field" type="text" autofocus role="combobox" aria-label="Find an author" placeholder="Find an author" aria-expanded="true" aria-controls={id} aria-activedescendant={lines[at] && `${id}-${at}`} value={text} onInput={({ currentTarget }) => { setText(currentTarget.value); setMarked(undefined); }} />
      <div class="author-list" id={id} role="listbox" aria-label="Authors" onMouseDown={(event) => event.preventDefault()}>
        {lines.map(({ id: key, name, which, site, count: posts }, i) => (
          <div key={key} id={`${id}-${i}`} class={`menu-item${i === at ? ' is-marked' : ''}`} role="option" aria-selected={chosen.has(key)} onClick={() => pick(key)}>
            <span class="menu-label"><bdi>{name}</bdi>{which !== '' && <span class="quiet"> {which}</span>}</span>
            {site !== '' && <span class="author-site">{siteName(site)}</span>}
            {posts !== undefined && <span class="menu-count">{count(posts)}</span>}
            {chosen.has(key) && <Icon name="check" size={14} />}
          </div>
        ))}
      </div>
      {!lines.length && <p class="menu-note">No author has this name.</p>}
      {found.length > MOST_SHOWN && <p class="menu-note">{counted(found.length - MOST_SHOWN, 'more author')}. Type a name to find them.</p>}
    </Popup>
  );
}
