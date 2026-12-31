/**
 * The controls every page of the panel is made of. Each one works with the keyboard, has a name for screen readers
 * and keeps the focus when the panel is drawn again.
 */
import { Component } from 'preact';
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { count } from './format.js';
import { SHOWN_NOTICES } from './store.js';

/** @typedef {import('./store.js').Store} Store */
/** @typedef {import('preact').ComponentChildren} Children */

/** Draws a component again whenever the store changes. @param {Store} store */
export function useStore(store) {
  const [, redraw] = useReducer((/** @type {number} */ times) => times + 1, 0);
  useLayoutEffect(() => store.subscribe(() => redraw(undefined)), [store]);
  return store;
}

/**
 * Around a part of the panel that must not take the others with it when it cannot be drawn.
 * @typedef {object} GuardProps
 * @property {Children} children
 * @property {Children} instead   stands there then
 * @property {unknown} [again]    another value makes it try again, unless that is false
 * @typedef {{ hasFailed: boolean }} GuardState
 */
/** @extends {Component<GuardProps, GuardState>} */
export class Guard extends Component {
  state = { hasFailed: false };

  /** @param {GuardProps} next */
  componentWillReceiveProps({ again }) {
    if (this.state.hasFailed && again && again !== this.props.again) this.setState({ hasFailed: false });
  }

  /** @param {unknown} error */
  componentDidCatch(error) {
    console.error('[ScrollCollector]', error);
    this.setState({ hasFailed: true });
  }

  render() {
    return this.state.hasFailed ? this.props.instead : this.props.children;
  }
}

const PATHS = {
  check: 'M4.5 12.8 9.6 18 19.8 6.8',
  close: 'M6.5 6.5l11 11m0-11-11 11',
  down: 'M5.5 9.2 12 15.6l6.5-6.4',
  download: 'M12 4v11m-5-5 5 5 5-5M4 20h16',
  external: 'M15 4h5v5M20 4l-9 9M18 14v5H5V6h5',
  heart: 'M12 20.2C6 15.8 3 12.6 3 9a4.8 4.8 0 0 1 9-2.3A4.8 4.8 0 0 1 21 9c0 3.6-3 6.8-9 11.2Z',
  kept: 'M6.5 4h11v16.5L12 16.2l-5.5 4.3Z',
  hidden: 'M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-2.6 3.3M6.6 6.7A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 5.3-1.6',
  moon: 'M19.6 14.6A8.2 8.2 0 1 1 9.4 4.4a7.6 7.6 0 0 0 10.2 10.2Z',
  more: 'M5 11.6a.4.4 0 1 0 0 .8.4.4 0 0 0 0-.8Zm7 0a.4.4 0 1 0 0 .8.4.4 0 0 0 0-.8Zm7 0a.4.4 0 1 0 0 .8.4.4 0 0 0 0-.8Z',
  pencil: 'M4 20h4L19 9l-4-4L4 16v4Z',
  plus: 'M12 4.5v15M4.5 12h15',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 2-4-4',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-14v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
  up: 'M5.5 14.8 12 8.4l6.5 6.4',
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

/** Whether what is pressed belongs to a text somebody is writing. @param {EventTarget|null} target */
export const isTyping = (target) => target instanceof Element && target.closest('input, textarea, select, [contenteditable]') !== null;

/**
 * Arrow keys, Home and End move the focus through a row of buttons, so that Tab stops only once for all of them.
 * @param {import('preact').TargetedKeyboardEvent<HTMLElement>} event   on the row
 * @returns {HTMLButtonElement|undefined} the button that got the focus
 */
export function stepInRow(event) {
  const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')].map((button) => /** @type {HTMLButtonElement} */ (button));
  const at = buttons.findIndex((button) => button === document.activeElement);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
  if (to === undefined) return undefined;
  event.preventDefault();
  const next = buttons[(to + buttons.length) % buttons.length];
  next.focus();
  return next;
}

/** Between a button and what opens beside it, and between that and the edge of the window, in pixels. */
const GAP = 4;
const EDGE = 8;

/**
 * Something that opens beside a button, in front of everything else. It stays with the button when the page moves,
 * and closes when the button leaves the window, on a click elsewhere and with Escape. The focus goes back to the button.
 * @param {{ beside: import('preact').RefObject<HTMLElement|null>, onClose: () => void, children: Children } & import('preact').HTMLAttributes<HTMLDivElement>} props
 */
export function Popup({ beside, onClose, children, ...rest }) {
  const popup = useRef(/** @type {HTMLDivElement|null} */ (null));
  useLayoutEffect(() => {
    const element = /** @type {HTMLDivElement} */ (popup.current);
    const button = /** @type {HTMLElement} */ (beside.current);
    const place = () => {
      const { left, top, bottom } = button.getBoundingClientRect();
      const below = innerHeight - bottom;
      const isBelow = below >= element.scrollHeight + 2 * EDGE || below >= top;
      element.style.top = isBelow ? `${bottom + GAP}px` : 'auto';
      element.style.bottom = isBelow ? 'auto' : `${innerHeight - top + GAP}px`;
      element.style.maxHeight = `${(isBelow ? below : top) - GAP - EDGE}px`;
      element.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - element.offsetWidth - EDGE))}px`;
    };
    const watcher = new IntersectionObserver((entries) => { if (!entries[entries.length - 1].isIntersecting) onClose(); });
    element.showPopover();
    place();
    watcher.observe(button);
    document.addEventListener('scroll', place, { capture: true, passive: true });
    addEventListener('resize', place);
    return () => {
      if (element.contains(document.activeElement)) button.focus({ preventScroll: true });
      watcher.disconnect();
      document.removeEventListener('scroll', place, { capture: true });
      removeEventListener('resize', place);
    };
  }, []);
  return <div ref={popup} popover="auto" onToggle={(event) => { if (/** @type {ToggleEvent} */ (/** @type {unknown} */ (event)).newState === 'closed') onClose(); }} {...rest}>{children}</div>;
}

/**
 * One line of a menu.
 * @typedef {object} MenuItem
 * @property {string} id
 * @property {string} label
 * @property {number} [count]
 * @property {boolean} [checked]    for menus that choose one of several
 * @property {boolean} [separated]  a line above it
 */

/**
 * Keeps the lines of an open menu where they are: what somebody is about to choose must not move away under the hand.
 * Numbers change, new lines come last, and one with a number stays when nothing is left of it.
 * @template {{ id: string, count?: number }} Line
 * @param {Line[]} lines
 * @returns {Line[]}
 */
export function useSteadyLines(lines) {
  // A map keeps the order in which its entries came.
  const steady = useRef(/** @type {Map<string, Line>} */ (new Map())).current;
  const now = new Set(lines.map(({ id }) => id));
  for (const [id, line] of steady) {
    if (now.has(id)) continue;
    if (line.count === undefined) steady.delete(id);
    else steady.set(id, { ...line, count: 0 });
  }
  for (const line of lines) steady.set(line.id, line);
  return [...steady.values()];
}

/**
 * A button that opens a list of choices. Arrow keys, Home, End and the first letters move, Enter chooses, Escape
 * closes and gives the focus back.
 * @param {{ label: string, items: MenuItem[], onPick: (id: string) => void, children: Children, class?: string, active?: boolean, disabled?: boolean, note?: string, tabIndex?: number }} props
 *   `label` names the button for screen readers and as its tooltip; `active`: a filter is set
 */
export function Menu({ label, items, onPick, children, class: className = 'icon-button', active = false, disabled = false, note, tabIndex }) {
  const [open, setOpen] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const id = useId();
  const pick = (/** @type {string} */ picked) => {
    setOpen(false);
    // Before anything happens: a question that opens now gives the focus back to where it is.
    button.current?.focus();
    onPick(picked);
  };
  return (
    <>
      <button ref={button} type="button" class={`${className}${active ? ' is-active' : ''}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} title={label} disabled={disabled} tabIndex={tabIndex} onClick={() => setOpen(!open)}>
        {children}
      </button>
      {open && <MenuLines id={id} label={label} note={note} items={items} beside={button} onPick={pick} onClose={() => setOpen(false)} />}
    </>
  );
}

/** What a menu shows while it is open. @param {{ id: string, label: string, note?: string, items: MenuItem[], beside: import('preact').RefObject<HTMLElement|null>, onPick: (id: string) => void, onClose: () => void }} props */
function MenuLines({ id, label, note, items: given, beside, onPick, onClose }) {
  const items = useSteadyLines(given);
  const typed = useRef({ text: '', at: 0 });
  const first = Math.max(0, items.findIndex((item) => item.checked));

  /** The line that starts with what was typed a moment ago; the same letter again finds the next one. @param {string} letter @param {number} at */
  const find = (letter, at) => {
    const now = Date.now();
    typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + letter, at: now };
    const isRepeated = [...typed.current.text].every((other) => other === letter);
    const from = isRepeated ? at + 1 : at;
    const order = items.map((_, i) => (from + i) % items.length);
    return order.find((i) => items[i].label.toLowerCase().startsWith(isRepeated ? letter : typed.current.text)) ?? at;
  };

  /** @param {import('preact').TargetedKeyboardEvent<HTMLElement>} event */
  const onKeyDown = (event) => {
    // What is pressed in a menu is for the menu, never for the page under it.
    event.stopPropagation();
    const lines = /** @type {HTMLElement[]} */ ([...event.currentTarget.querySelectorAll('[role^="menuitem"]')]);
    const at = lines.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const go = (/** @type {number} */ to) => lines[(to + lines.length) % lines.length].focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(lines.length - 1);
    else if (event.key === 'Tab') return onClose();
    else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) go(find(event.key.toLowerCase(), at));
    else return;
    event.preventDefault();
  };

  return (
    <Popup beside={beside} onClose={onClose} id={id} class="menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {note && <p class="menu-note">{note}</p>}
      {items.map((item, i) => (
        <button key={item.id} type="button" tabIndex={-1} autofocus={i === first} role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} class={`menu-item${item.separated ? ' is-separated' : ''}`} onClick={() => onPick(item.id)}>
          <span class="menu-label">{item.label}</span>
          {item.count !== undefined && <span class="menu-count">{count(item.count)}</span>}
          {item.checked && <Icon name="check" size={14} />}
        </button>
      ))}
    </Popup>
  );
}

/**
 * A question in front of everything else. Escape and "Cancel" close it; the browser gives the focus back to where it was.
 * @param {{ title: string, children?: Children, confirm: string, danger?: boolean, onConfirm: () => void, onClose: () => void }} props
 */
export function Dialog({ title, children, confirm, danger = false, onConfirm, onClose }) {
  const dialog = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const id = useId();
  useLayoutEffect(() => dialog.current?.showModal(), []);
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

/**
 * Short messages at the bottom of the panel, read out by screen readers. Ctrl+Z does what the last "Undo" offers, also
 * while newer messages are shown instead of it. When a message with the focus goes away, the focus returns to where it
 * came from.
 * @param {{ store: Store }} props
 */
export function Notices({ store }) {
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
  const cameFrom = useRef(/** @type {HTMLElement|null} */ (null));
  const hadFocus = box.current?.contains(document.activeElement);

  useLayoutEffect(() => {
    if (!hadFocus || box.current?.contains(document.activeElement)) return;
    const back = cameFrom.current?.isConnected ? cameFrom.current : /** @type {HTMLElement|null} */ (document.querySelector('[role="tab"][aria-selected="true"]'));
    back?.focus();
  });

  /** @param {import('./store.js').Notice} notice */
  const act = ({ id, action }) => {
    store.dismiss(id);
    action?.run();
  };

  useEffect(() => {
    /** The newest message at the moment somebody last wrote into a text box. @type {WeakMap<object, number>} */
    const written = new WeakMap();
    const onInput = (/** @type {Event} */ event) => {
      // A switch and a choice send a plain event: nothing was written.
      if (event instanceof InputEvent && event.target) written.set(event.target, store.notices.at(-1)?.id ?? 0);
    };
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      // The browser goes by the number of the key: on a Greek or Russian keyboard it writes another letter.
      const isZ = event.key === 'z' || event.keyCode === 90;
      if (!isZ || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const undoable = store.notices.findLast(({ action }) => action?.label === 'Undo');
      // What was written after the message is taken back first, by the browser.
      if (!undoable || (written.get(event.target ?? document) ?? 0) >= undoable.id) return;
      event.preventDefault(); // the browser would also take back the last words in the search box
      act(undoable);
    };
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('input', onInput);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [store]);

  return (
    <div ref={box} class="notices" role="status" onFocusIn={({ relatedTarget }) => { if (relatedTarget instanceof HTMLElement && !box.current?.contains(relatedTarget)) cameFrom.current = relatedTarget; }}>
      {store.notices.slice(-SHOWN_NOTICES).map((notice) => (
        <div class="notice" key={notice.id}>
          <span>{notice.text}</span>
          {notice.action && <button type="button" class="notice-action" title={notice.action.label === 'Undo' ? 'Undo (Ctrl+Z)' : undefined} onClick={() => act(notice)}>{notice.action.label}</button>}
          <IconButton icon="close" label="Close this message" onClick={() => store.dismiss(notice.id)} />
        </div>
      ))}
    </div>
  );
}
