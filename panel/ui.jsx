/**
 * The controls every page of the panel is made of. Each one works with the keyboard, has a name for screen readers
 * and keeps the focus when the panel is drawn again.
 */
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { count } from './format.js';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('preact').ComponentChildren} Children */

/** Draws a component again whenever the store changes. @param {Store} store */
export function useStore(store) {
  const [, redraw] = useReducer((/** @type {number} */ times) => times + 1, 0);
  useLayoutEffect(() => store.subscribe(() => redraw(undefined)), [store]);
  return store;
}

const PATHS = {
  check: 'M20 6 9 17l-5-5',
  close: 'M18 6 6 18M6 6l12 12',
  down: 'm6 9 6 6 6-6',
  download: 'M12 4v11m-5-5 5 5 5-5M4 20h16',
  external: 'M15 4h5v5M20 4l-9 9M18 14v5H5V6h5',
  heart: 'M20.8 5.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l8.8 8.8 8.8-8.8a5.5 5.5 0 0 0 0-7.8Z',
  hidden: 'M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-2.6 3.3M6.6 6.7A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 5.3-1.6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5v-5m0-3h.01',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  pause: 'M8 5v14M16 5v14',
  pencil: 'M4 20h4L19 9l-4-4L4 16v4Z',
  play: 'M7 4v16l13-8L7 4Z',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-4-4',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-14v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  up: 'm18 15-6-6-6 6',
  upload: 'M12 15V4m-5 5 5-5 5 5M4 20h16'
};
/** @typedef {keyof typeof PATHS} IconName */

/** @param {{ name: IconName, size?: number, filled?: boolean }} props */
export const Icon = ({ name, size = 16, filled = false }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

/**
 * @param {{ kind?: 'primary'|'plain'|'danger', icon?: IconName, children: Children } & import('preact').ButtonHTMLAttributes<HTMLButtonElement>} props
 */
export const Button = ({ kind = 'plain', icon, children, ...rest }) => (
  <button type="button" class={`button button-${kind}`} {...rest}>
    {icon && <Icon name={icon} size={14} />}
    {children}
  </button>
);

/** A button that shows only a picture; `label` says what it does. @param {{ icon: IconName, label: string, filled?: boolean } & import('preact').ButtonHTMLAttributes<HTMLButtonElement>} props */
export const IconButton = ({ icon, label, filled, ...rest }) => (
  <button type="button" class="icon-button" aria-label={label} title={label} {...rest}>
    <Icon name={icon} filled={filled} />
  </button>
);

/**
 * @param {{ checked: boolean, onChange: (checked: boolean) => void, label: string, showLabel?: boolean, disabled?: boolean, describedBy?: string }} props
 */
export const Switch = ({ checked, onChange, label, showLabel = false, disabled, describedBy }) => (
  <button type="button" class="switch" role="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} disabled={disabled} onClick={() => onChange(!checked)}>
    {showLabel && <span class="switch-label">{label}</span>}
    <span class="switch-track"><span class="switch-thumb" /></span>
  </button>
);

/**
 * One line of a menu.
 * @typedef {object} MenuItem
 * @property {string} id
 * @property {string} label
 * @property {number} [count]
 * @property {boolean} [checked]    for menus that choose one of several
 * @property {boolean} [danger]
 * @property {boolean} [separated]  a line above it
 */

/**
 * A button that opens a list of choices. Arrow keys, Home, End and the first letters move, Enter chooses, Escape
 * closes and gives the focus back.
 * @param {{ label: string, items: MenuItem[], onPick: (id: string) => void, children: Children, class?: string, active?: boolean, disabled?: boolean, note?: string }} props
 *   `label` names the button for screen readers and as its tooltip; `active`: a filter is set
 */
export function Menu({ label, items, onPick, children, class: className = 'icon-button', active = false, disabled = false, note }) {
  const [open, setOpen] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const list = useRef(/** @type {HTMLDivElement|null} */ (null));
  const typed = useRef({ text: '', at: 0 });
  const id = useId();

  useLayoutEffect(() => {
    if (!open || !list.current || !button.current) return;
    const menu = list.current;
    menu.showPopover();
    const from = button.current.getBoundingClientRect();
    const size = menu.getBoundingClientRect();
    const below = innerHeight - from.bottom;
    menu.style.left = `${Math.max(8, Math.min(from.left, innerWidth - size.width - 8))}px`;
    if (below >= size.height + 12 || below >= from.top) {
      menu.style.top = `${from.bottom + 4}px`;
      menu.style.maxHeight = `${below - 12}px`;
    } else {
      menu.style.bottom = `${innerHeight - from.top + 4}px`;
      menu.style.maxHeight = `${from.top - 12}px`;
    }
    /** @type {HTMLElement|null} */ (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector('[role^="menuitem"]'))?.focus();
  }, [open]);

  const close = (giveFocusBack = true) => {
    setOpen(false);
    if (giveFocusBack) button.current?.focus();
  };

  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    const lines = /** @type {HTMLElement[]} */ ([...(list.current?.querySelectorAll('[role^="menuitem"]') ?? [])]);
    const at = lines.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const go = (/** @type {number} */ to) => lines[(to + lines.length) % lines.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(lines.length - 1);
    else if (event.key === 'Escape') close();
    else if (event.key === 'Tab') return close(false);
    else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase(), at: now };
      const found = items.findIndex((item) => item.label.toLowerCase().startsWith(typed.current.text));
      if (found >= 0) go(found);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <button ref={button} type="button" class={`${className}${active ? ' is-active' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} title={label} disabled={disabled} onClick={() => setOpen(!open)}>
        {children}
      </button>
      {open && (
        <div ref={list} id={id} class="menu" role="menu" aria-label={label} popover="auto" onKeyDown={onKeyDown} onToggle={(event) => { if (/** @type {ToggleEvent} */ (/** @type {unknown} */ (event)).newState === 'closed') setOpen(false); }}>
          {note && <p class="menu-note">{note}</p>}
          {items.map((item) => (
            <button key={item.id} type="button" tabIndex={-1} role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} class={`menu-item${item.danger ? ' is-danger' : ''}${item.separated ? ' is-separated' : ''}`} onClick={() => { close(); onPick(item.id); }}>
              <span class="menu-label">{item.label}</span>
              {item.count !== undefined && <span class="menu-count">{count(item.count)}</span>}
              {item.checked && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * A question in front of everything else. Escape and "Cancel" close it, and the focus goes back to where it was.
 * @param {{ title: string, children?: Children, confirm: string, danger?: boolean, onConfirm: () => void, onClose: () => void }} props
 */
export function Dialog({ title, children, confirm, danger = false, onConfirm, onClose }) {
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const id = useId();
  useEffect(() => {
    const before = /** @type {HTMLElement|null} */ (document.activeElement);
    dialog.current?.showModal();
    return () => before?.focus();
  }, []);
  return (
    <dialog ref={dialog} class="dialog" aria-labelledby={id} onClose={onClose}>
      <h2 id={id}>{title}</h2>
      {children}
      <div class="dialog-actions">
        <Button onClick={() => dialog.current?.close()}>Cancel</Button>
        <Button kind={danger ? 'danger' : 'primary'} onClick={() => { onConfirm(); dialog.current?.close(); }}>{confirm}</Button>
      </div>
    </dialog>
  );
}

/** Short messages at the bottom of the panel, read out by screen readers. @param {{ store: Store }} props */
export const Notices = ({ store }) => (
  <div class="notices" role="status">
    {store.notices.map(({ id, text, action }) => (
      <div class="notice" key={id}>
        <span>{text}</span>
        {action && <button type="button" class="notice-action" onClick={() => { store.dismiss(id); action.run(); }}>{action.label}</button>}
        <IconButton icon="close" label="Close this message" onClick={() => store.dismiss(id)} />
      </div>
    ))}
  </div>
);
