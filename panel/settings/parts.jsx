/** What the sections of the Settings page are made of. */
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Button, Icon, Menu, Switch } from '../ui.jsx';

/** @typedef {import('preact').ComponentChildren} Children */

/** @param {{ title: string, intro?: Children, children: Children }} props */
export function Section({ title, intro, children }) {
  const id = useId();
  return (
    <section class="settings-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {intro && <p class="quiet">{intro}</p>}
      {children}
    </section>
  );
}

/**
 * A long part of the page, closed at first. Its heading opens it; `summary` says what is inside while it is closed.
 * @param {{ title: string, summary: string, level: 'h2'|'h3', children: Children }} props
 */
export function Fold({ title, summary, level: Heading, children }) {
  const [isOpen, setIsOpen] = useState(/** @type {boolean|undefined} */ (undefined)); // undefined: nothing is drawn before the first opening
  const id = useId();
  return (
    <div class="fold">
      <Heading>
        <button type="button" class="fold-button" aria-expanded={isOpen === true} aria-controls={id} onClick={() => setIsOpen(!isOpen)}>
          <span class="fold-title">{title}</span>
          <span class="fold-summary">{summary}</span>
          <Icon name={isOpen ? 'up' : 'down'} size={14} />
        </button>
      </Heading>
      <div id={id} class="fold-content" hidden={!isOpen}>{isOpen !== undefined && children}</div>
    </div>
  );
}

/**
 * A switch with its name.
 * @param {object} props
 * @param {string} props.label
 * @param {boolean} props.checked
 * @param {(checked: boolean) => void} props.onChange
 * @param {string} [props.note]        what it does, or how it is doing
 * @param {boolean} [props.isCaution]  the note says that something does not work
 * @param {Children} [props.aside]     a small button beside the switch
 * @param {Children} [props.children]  buttons for what the note says
 */
export function Setting({ label, checked, onChange, note, isCaution = false, aside, children }) {
  const id = useId();
  return (
    <div class="setting">
      <Switch label={label} showLabel checked={checked} onChange={onChange} describedBy={note ? id : undefined} />
      {aside}
      {note && <div class="note"><p id={id} class={isCaution ? 'is-caution' : 'quiet'}>{note}</p>{children}</div>}
    </div>
  );
}

/**
 * One of several, chosen from a menu that shows which one it is.
 * @param {{ label: string, choices: { id: string, label: string }[], chosen: string, onPick: (id: string) => void }} props
 */
export function Choice({ label, choices, chosen, onPick }) {
  const items = choices.map((choice) => ({ ...choice, checked: choice.id === chosen }));
  const name = items.find(({ checked }) => checked)?.label;
  return (
    <div class="line">
      <span>{label}</span>
      <Menu label={`${label}: ${name}`} class="button button-plain" onPick={onPick} items={items}>{name} <Icon name="down" size={14} /></Menu>
    </div>
  );
}

/** Why something did not work, also for screen readers. @param {{ children: Children }} props */
export const Problem = ({ children }) => <p class="problem" role="status">{children}</p>;

/**
 * A box with a button. A text that is not accepted stays in the box, with the reason below it.
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.button
 * @param {string} [props.value]   what is set now; a box that adds something begins empty
 * @param {Children} [props.help]  what belongs into the box
 * @param {string} [props.placeholder]
 * @param {'text'|'password'} [props.type]
 * @param {(text: string) => Promise<string|undefined>} props.submit   answers with the reason when a text is not accepted; called inside the click, so that it can ask for Chrome's permission
 * @param {(text: string) => void} [props.onType]
 */
export function TextForm({ label, button, value = '', help, placeholder, type = 'text', submit, onType }) {
  const [typed, setTyped] = useState(/** @type {string|undefined} */ (undefined)); // undefined: as it is set
  const [problem, setProblem] = useState('');
  const box = useRef(/** @type {HTMLInputElement|null} */ (null));
  const underWay = useRef(/** @type {string|undefined} */ (undefined));
  const id = useId();

  /** @param {string|undefined} text */
  const change = (text) => {
    setTyped(text);
    setProblem('');
    onType?.(text ?? '');
  };
  /** @param {Event} event */
  const onSubmit = async (event) => {
    event.preventDefault();
    const text = typed ?? value;
    if (underWay.current === text) return; // two quick clicks would make Chrome ask twice
    underWay.current = text;
    const reason = await submit(text.trim());
    underWay.current = undefined;
    if (reason) setProblem(reason);
    else if (box.current?.value === text) change(undefined); // otherwise the next entry was typed meanwhile
  };

  return (
    <form class="text-form" onSubmit={onSubmit}>
      <label id={`${id}-label`} for={id}>{label}</label>
      <div class="field-line">
        <input ref={box} id={id} class="field" type={/** @type {'text'} */ (type)} value={typed ?? value} placeholder={placeholder} autocomplete="off" spellcheck={false} aria-describedby={help ? `${id}-help` : undefined} aria-invalid={problem !== ''} onInput={(event) => change(event.currentTarget.value)} />
        <Button type="submit" aria-describedby={`${id}-label`}>{button}</Button>
      </div>
      {help && <p id={`${id}-help`} class="quiet">{help}</p>}
      <Problem>{problem}</Problem>
    </form>
  );
}

/**
 * Keeps the focus where it was: when the control that has it goes away, for example with the entry it removed, the next
 * control of the same part takes it, or the one before.
 * @param {{ current: HTMLElement|null }} page
 */
export function useFocusKeeper(page) {
  useEffect(() => {
    const area = /** @type {HTMLElement} */ (page.current);
    let focused = area;
    /** @type {HTMLElement[]} */
    let controls = [];
    /** @param {FocusEvent} event */
    const remember = (event) => {
      focused = /** @type {HTMLElement} */ (event.target);
      const part = /** @type {HTMLElement} */ (focused.closest('.fold-content') ?? focused.closest('.settings-section'));
      controls = [.../** @type {NodeListOf<HTMLElement>} */ (part.querySelectorAll('button, input, a'))];
    };
    const observer = new MutationObserver(() => {
      if (focused.isConnected || document.activeElement !== document.body) return;
      const at = controls.indexOf(focused);
      [...controls.slice(at + 1), ...controls.slice(0, at).reverse()].find((control) => control.isConnected && !control.closest('[hidden]'))?.focus();
    });
    area.addEventListener('focusin', remember);
    observer.observe(area, { childList: true, subtree: true });
    return () => {
      area.removeEventListener('focusin', remember);
      observer.disconnect();
    };
  }, []);
}
