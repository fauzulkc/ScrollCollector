// @vitest-environment happy-dom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog, IconButton, Menu, Notices, stepInRow, Switch, useStore } from '../panel/ui.jsx';

// What a browser does and happy-dom does not: a layer opens in front and gives the focus to what asks for it.
HTMLElement.prototype.showPopover = function showPopover() {
  /** @type {HTMLElement|null} */ (this.querySelector('[autofocus]'))?.focus();
};

let root;
beforeEach(() => {
  root = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  render(null, root);
  root.remove();
});

const show = (element) => act(() => render(element, root));
const button = (name) => [...document.querySelectorAll('button')].find((element) => (element.getAttribute('aria-label') ?? element.textContent) === name);
const press = (key, more = {}) => act(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); });
const focused = () => document.activeElement.textContent;

describe('a menu', () => {
  const ITEMS = [{ id: '', label: 'Any topic', checked: false }, { id: 'weather', label: 'Weather', count: 1204, checked: true }, { id: 'jobs', label: 'Jobs', count: 3, checked: false }, { id: 'joy', label: 'Joy', count: 2, checked: false }];

  it('opens on the chosen line, moves with the keys, and gives the focus back with the choice', async () => {
    const onPick = vi.fn();
    const onPage = vi.fn();
    await show(<div onKeyDown={onPage}><Menu label="Topic" items={ITEMS} onPick={onPick}>Topic</Menu></div>);
    const opener = button('Topic');
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    await act(() => opener.click());
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(focused()).toBe('Weather1,204');

    await press('ArrowDown');
    expect(focused()).toBe('Jobs3');
    await press('End');
    await press('ArrowDown');
    expect(focused()).toBe('Any topic');
    await press('ArrowUp');
    expect(focused()).toBe('Joy2');
    await press('Home');
    expect(focused()).toBe('Any topic');
    // The page under the menu hears nothing of it.
    expect(onPage).not.toHaveBeenCalled();

    await act(() => document.activeElement.click());
    expect(onPick.mock.calls).toEqual([['']]);
    expect(document.activeElement).toBe(opener);
    expect(document.querySelector('[role="menu"]')).toBe(null);
  });

  it('finds a line by its first letters', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await show(<Menu label="Topic" items={ITEMS} onPick={() => {}}>Topic</Menu>);
    await act(() => button('Topic').click());
    await press('j');
    expect(focused()).toBe('Jobs3');
    await press('o');
    await press('y');
    expect(focused()).toBe('Joy2');
    // A while later it is a new search. The same letter again goes on to the next one, and around.
    vi.setSystemTime(Date.now() + 1000);
    await press('j');
    expect(focused()).toBe('Jobs3');
    await press('j');
    expect(focused()).toBe('Joy2');
    vi.useRealTimers();
  });
});

describe('an open menu', () => {
  const line = (id, count, checked = false) => ({ id, label: id, count, checked });
  const lines = () => [...document.querySelectorAll('[role^="menuitem"]')].map(({ textContent }) => textContent);

  it('keeps its lines where they are while the numbers change, and its focus', async () => {
    const onPick = vi.fn();
    const menu = (...items) => show(<Menu label="Site" items={items} onPick={onPick}>Site</Menu>);
    await menu(line('X', 5), line('LinkedIn', 3), line('Medium', 1));
    await act(() => button('Site').click());
    await press('ArrowDown');
    await menu(line('LinkedIn', 6), line('GitHub', 6), line('X', 5));
    expect(lines()).toEqual(['X5', 'LinkedIn6', 'Medium0', 'GitHub6']);
    expect(focused()).toBe('LinkedIn6');
    await act(() => document.activeElement.click());
    expect(onPick).toHaveBeenCalledWith('LinkedIn');

    // The next time it opens in the order of that moment.
    await act(() => button('Site').click());
    expect(lines()).toEqual(['LinkedIn6', 'GitHub6', 'X5']);
  });
});

describe('a row of buttons', () => {
  it('is walked through with the arrow keys, without those that are switched off', async () => {
    await show(<div onKeyDown={stepInRow}><button>one</button><button disabled>two</button><button>three</button></div>);
    button('one').focus();
    await press('ArrowRight');
    expect(focused()).toBe('three');
    await press('ArrowRight');
    expect(focused()).toBe('one');
    await press('End');
    expect(focused()).toBe('three');
    await press('x');
    expect(focused()).toBe('three');
  });
});

describe('a switch and a button with a picture', () => {
  it('say what they are, whether they are on, and what they will do', async () => {
    const onChange = vi.fn();
    await show(<><Switch checked label="Read Medium" onChange={onChange} /><IconButton icon="trash" label="Remove" /></>);
    const [reads, remove] = document.querySelectorAll('button');
    expect([reads.getAttribute('role'), reads.getAttribute('aria-label'), reads.getAttribute('aria-checked')]).toEqual(['switch', 'Read Medium', 'true']);
    expect([remove.getAttribute('aria-label'), remove.title]).toEqual(['Remove', 'Remove']);
    reads.click();
    expect(onChange).toHaveBeenCalledWith(false);
  });
});

describe('a question', () => {
  const ask = async () => {
    const [onConfirm, onClose] = [vi.fn(), vi.fn()];
    await show(<Dialog title="Remove these 35 posts?" confirm="Remove" danger onConfirm={onConfirm} onClose={onClose}><p>2 favourites stay.</p></Dialog>);
    return { onConfirm, onClose };
  };

  it('does nothing before somebody agrees', async () => {
    const { onConfirm, onClose } = await ask();
    expect(document.querySelector('dialog').open).toBe(true);
    await act(() => button('Cancel').click());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does it once when they do', async () => {
    const { onConfirm, onClose } = await ask();
    await act(() => button('Remove').click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  /** As much of a store as messages need. */
  function createMessages(...notices) {
    const listeners = new Set();
    const store = {
      notices,
      subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      dismiss(id) {
        store.notices = store.notices.filter((notice) => notice.id !== id);
        for (const listener of listeners) listener();
      }
    };
    return store;
  }
  const Panel = ({ store }) => <><button>before</button><input aria-label="words" /><Notices store={useStore(store)} /></>;

  it('are read out by a screen reader, and go away with their button', async () => {
    const store = createMessages({ id: 1, text: 'Link copied.' });
    await show(<Panel store={store} />);
    expect(document.querySelector('[role="status"]').textContent).toBe('Link copied.');
    await act(() => button('Close this message').click());
    expect(document.querySelector('[role="status"]').textContent).toBe('');
  });

  const messages = () => [...document.querySelectorAll('.notice span')].map((element) => element.textContent);
  /** Messages that offer to take something back, and what was taken back so far. */
  function createRemovals(...names) {
    const taken = [];
    return { taken, store: createMessages(...names.map((name, i) => ({ id: i + 1, text: `Removed ${name}.`, action: { label: 'Undo', run: () => taken.push(name) } }))) };
  }

  it('are shown two at a time, the newest, and an older one again when a newer one goes', async () => {
    const { store } = createRemovals('one', 'two', 'three', 'four');
    await show(<Panel store={store} />);
    expect(messages()).toEqual(['Removed three.', 'Removed four.']);
    await act(() => store.dismiss(3));
    expect(messages()).toEqual(['Removed two.', 'Removed four.']);
  });

  it('are answered with Ctrl+Z, the last one first, also those that wait behind newer ones', async () => {
    const { store, taken } = createRemovals('one', 'two', 'three');
    store.notices.push({ id: 4, text: 'Link copied.' }, { id: 5, text: 'Saved.' });
    await show(<Panel store={store} />);
    button('before').focus();
    await press('z', { ctrlKey: true, shiftKey: true });
    await press('z');
    expect(taken).toEqual([]);
    for (const key of [{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true }, { ctrlKey: true }]) await press('z', key);
    expect(taken).toEqual(['three', 'two', 'one']);
    expect(messages()).toEqual(['Link copied.', 'Saved.']);
  });

  it('are answered with the key the browser takes for Z, whatever letter it writes', async () => {
    const { store, taken } = createRemovals('one', 'two');
    await show(<Panel store={store} />);
    button('before').focus();
    await press('я', { keyCode: 90, ctrlKey: true }); // Russian
    expect(taken).toEqual(['two']);
    await press('y', { keyCode: 89, code: 'KeyZ', ctrlKey: true }); // German: Y is where others have Z
    await press('ż', { keyCode: 90, ctrlKey: true, altKey: true }); // Polish: a letter, written with Ctrl and Alt
    expect(taken).toEqual(['two']);
    await press('z', { keyCode: 90, code: 'KeyY', ctrlKey: true });
    expect(taken).toEqual(['two', 'one']);
  });

  it('leave Ctrl+Z to a text box in which somebody has written since', async () => {
    const { store, taken } = createRemovals('one', 'two');
    await show(<Panel store={store} />);
    const box = document.querySelector('input');
    const write = () => box.dispatchEvent(new InputEvent('input', { bubbles: true }));
    /** Whether the browser gets the key too: it would take back words in the box. */
    const undo = async () => {
      const key = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
      await act(() => { box.dispatchEvent(key); });
      return !key.defaultPrevented;
    };
    box.focus();
    expect(await undo()).toBe(false);
    expect(taken).toEqual(['two']);
    write();
    expect(await undo()).toBe(true);
    expect(taken).toEqual(['two']);

    store.notices.push({ id: 3, text: 'Removed three.', action: { label: 'Undo', run: () => taken.push('three') } });
    box.dispatchEvent(new Event('input', { bubbles: true })); // as a switch sends it: nothing was written
    expect(await undo()).toBe(false);
    expect(taken).toEqual(['two', 'three']);
    expect(await undo()).toBe(true);
    button('before').focus();
    await press('z', { ctrlKey: true });
    expect(taken).toEqual(['two', 'three', 'one']);
    expect(await undo()).toBe(true);
  });
});
