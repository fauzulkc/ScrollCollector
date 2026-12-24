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

  it('are answered with Ctrl+Z, the last one first, but not while somebody types', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const store = createMessages({ id: 1, text: 'Removed one.', action: { label: 'Undo', run: first } }, { id: 2, text: 'Removed two.', action: { label: 'Undo', run: second } }, { id: 3, text: 'Link copied.' });
    await show(<Panel store={store} />);
    document.querySelector('input').focus();
    await press('z', { ctrlKey: true });
    expect(store.notices).toHaveLength(3);

    button('before').focus();
    await press('z', { ctrlKey: true });
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
    await press('z', { metaKey: true });
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    expect(document.querySelector('.notices').textContent).toBe('Link copied.');
  });
});
