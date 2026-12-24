/**
 * The list of posts. It may hold any number of them: only the cards near the window are in the page, empty space stands
 * for the rest (lines.js), and everything that is drawn is measured.
 *
 * What the person looks at must not move when something above it turns out to be higher or lower than expected. While
 * they scroll, the browser takes care of that (scroll anchoring, which does not disturb a turning wheel). When the list
 * itself changes, this component puts what they are busy with back in its place.
 */
import { Component, createRef } from 'preact';
import { counted } from '../format.js';
import { Icon } from '../ui.jsx';
import { Lines } from './lines.js';
import { ToTop } from './ToTop.jsx';

/** @typedef {import('./items.js').Item} Item */
/** Where a way through the list ends: at an item that comes into view, or at the beginning of what this item is the heading of. @typedef {{ key: Item['key'], takesFocus: boolean, isHeading?: boolean }} Goal */

/** Cards are drawn this far beyond the window, so that scrolling does not outrun them. In pixels. */
const MARGIN = 400;
/** Around a card that is brought into view. */
const AIR = 8;
/** An arrow key moves this far through a card that is higher than the window. */
const STEP = 60;
/** What has less than this left below the upper edge of the window is as good as gone. */
const SLIVER = 60;

/** The first of these in a line is the card itself, or the button of a line that is not a card. */
const FOCUSABLE = /** @type {'button'} */ ('[tabindex], button');

/**
 * @typedef {object} ListProps
 * @property {Item[]} items     at least one; another array means that something has changed
 * @property {object} subject   what the person chose to look at: another object begins at the top
 * @property {(item: Item, isStop: boolean) => import('preact').VNode} draw   `isStop`: this card is the one Tab leads to
 * @property {(enter: () => void) => import('preact').VNode} above   stands above the list and scrolls away with it; enter() gives the focus to the list
 * @property {{ current: List|null }} handle   is given this component: the page around it can show() an item
 */

/** @extends {Component<ListProps>} */
export class List extends Component {
  /** @param {ListProps} props */
  constructor(props) {
    super(props);
    this.scroller = /** @type {{ current: HTMLDivElement }} */ (/** @type {unknown} */ (createRef()));
    this.body = /** @type {{ current: HTMLDivElement }} */ (/** @type {unknown} */ (createRef()));
    /** The window over the list: how far down its upper edge is (above the list: negative), and its height. */
    this.top = 0;
    this.isAtTop = true;
    this.height = innerHeight;
    this.lines = new Lines(props.items, innerWidth);
    /** Whether the heights that are estimated were learned from cards of this width. */
    this.hasLearned = false;
    this.subject = props.subject;
    /** The lines in the page; `to` is the first one that is not. */
    this.drawn = { from: 0, to: 0 };
    /** The post that had the focus last. @type {Item['key']|undefined} */
    this.current = undefined;
    /** The newest post the person has seen at the top of the list. */
    this.newestSeen = newestOf(props.items);

    // What is left to do when the list has been drawn:
    /** This item stands so many pixels below the upper edge of the window. @type {{ key: Item['key'], at: number }|undefined} */
    this.hold = undefined;
    /** This item had the focus, and may have lost it. @type {{ lines: Lines, index: number }|undefined} */
    this.hadFocus = undefined;
    /** Something above the list had it. */
    this.hadFocusAbove = false;
    /** Somebody goes there. @type {Goal|undefined} */
    this.goal = undefined;
  }

  componentDidMount() {
    this.props.handle.current = this;
    // The panel changes its size, or a card does because its picture has arrived.
    this.observer = new ResizeObserver(() => requestAnimationFrame(this.settle));
    this.observer.observe(this.scroller.current);
    this.observer.observe(this.body.current);
    this.settle();
  }

  componentDidUpdate() {
    this.settle();
  }

  componentWillUnmount() {
    this.props.handle.current = null;
    this.observer?.disconnect();
  }

  get hasFocus() {
    return this.body.current.contains(document.activeElement);
  }

  /** The elements of the drawn items. */
  get cells() {
    return [...this.body.current.children].slice(1, -1);
  }

  /** The index of the first drawn item. */
  get first() {
    return this.lines.starts[this.drawn.from];
  }

  /** @param {Item['key']} key @returns {Element|undefined} undefined when it is not drawn */
  cellOf(key) {
    return this.cells[this.lines.indexOf(key) - this.first];
  }

  /** The index of the item an element is part of, or -1. @param {Element|null} element */
  indexWith(element) {
    const place = this.cells.findIndex((cell) => cell.contains(element));
    return place < 0 ? -1 : this.first + place;
  }

  /**
   * Whether places can be read from the page. Not while another page is shown: nothing here has a size then. Not when
   * the panel has got another width either: the browser has squeezed the old lines into it. What was known before is
   * right in both cases.
   */
  get canBeMeasured() {
    return this.body.current.clientWidth === this.lines.width;
  }

  /** Reads where the window is. */
  look() {
    const scroller = this.scroller.current;
    this.isAtTop = scroller.scrollTop === 0;
    this.top = scroller.getBoundingClientRect().top - this.body.current.getBoundingClientRect().top;
    this.height = scroller.clientHeight;
  }

  /** Whether what is in the page reaches far enough beyond the window. */
  isEnough() {
    const { lines, drawn, top, height } = this;
    return lines.lineAt(top - MARGIN / 2) >= drawn.from && lines.lineAt(top + height + MARGIN / 2) < drawn.to;
  }

  /** What comes at the top is new until the person has been there. @returns {boolean} whether they see something new right now */
  seesNew() {
    const newest = newestOf(this.lines.items);
    if (newest <= this.newestSeen || this.top > this.lines.offsetOf(this.lines.postFrom(0, 1))) return false;
    this.newestSeen = newest;
    return true;
  }

  /** How many posts have come at the top since the person was there. */
  countNew() {
    const posts = this.lines.items.filter((item) => item.kind === 'post');
    const seen = posts.findIndex(({ key }) => key <= this.newestSeen);
    return seen < 0 ? posts.length : seen;
  }

  onScroll = () => {
    // The browser reports this in the next frame. By then somebody may have opened another page.
    if (!this.canBeMeasured) return;
    this.look();
    if (this.seesNew() || !this.isEnough()) this.forceUpdate();
  };

  /** Before drawing: there are other items, or there is more or less room for them. @param {number} width */
  rebuild(width) {
    const { items, subject } = this.props;
    const hasOtherWidth = width !== this.lines.width;
    if (hasOtherWidth) this.hasLearned = false;
    const lines = new Lines(items, width, hasOtherWidth ? undefined : this.lines.heights);
    if (subject === this.subject) this.hold = this.anchorIn(lines);
    else {
      this.subject = subject;
      this.scroller.current.scrollTop = 0;
      this.look();
      this.hold = undefined;
      this.current = undefined;
      const first = items[lines.postFrom(0, 1)];
      if (this.hadFocus && first) this.goal = { key: first.key, takesFocus: true };
    }
    this.drawn = hasOtherWidth ? { from: 0, to: 0 } : this.drawnIn(lines);
    this.lines = lines;
    // Without anything to hold, the person is at the top, where they see what comes.
    if (!this.hold) this.newestSeen = newestOf(items);
    if (this.goal && lines.indexOf(this.goal.key) < 0) this.goal = undefined;
  }

  /** Where the items that are in the page are in other lines; nothing when they are not together any more. @param {Lines} next */
  drawnIn(next) {
    const { lines: { items, starts }, drawn: { from, to } } = this;
    const [first, last] = [items[starts[from]], items[starts[to] - 1]].map(({ key }) => next.indexOf(key));
    const isTogether = first >= 0 && last - first === starts[to] - 1 - starts[from];
    return isTogether ? { from: next.lineOf(first), to: next.lineOf(last) + 1 } : { from: 0, to: 0 };
  }

  /** The drawn items in the window, except days, and how far each one is below its upper edge. */
  get inView() {
    const { lines, first, top, height, canBeMeasured } = this;
    const edge = this.scroller.current.getBoundingClientRect().top;
    return this.cells.map((cell, i) => {
      const index = first + i;
      return { cell, index, at: canBeMeasured ? cell.getBoundingClientRect().top - edge : lines.offsetOf(index) - top };
    }).filter(({ index, at }) => lines.items[index].kind !== 'day' && at + lines.heightOf(lines.items[index]) > SLIVER && at < height);
  }

  /**
   * What must not move on the screen when the list changes: what has the focus or is under the pointer, or else the
   * first post in view. What comes after a post that is gone takes its place, so that somebody who removes one after
   * the other finds the button where it was. Nothing is held when nobody is busy at the top: there, new posts push the
   * others down.
   * @param {Lines} next
   */
  anchorIn(next) {
    const { items } = this.lines;
    const { inView } = this;
    const busy = inView.find(({ cell }) => cell.matches(':focus-within')) ?? inView.find(({ cell }) => cell.matches(':hover'));
    if (!busy && this.isAtTop) return undefined;
    const isStillThere = (/** @type {Item} */ item) => item.kind !== 'day' && isIn(item, next);
    const successor = busy && items.slice(busy.index).find(isStillThere);
    if (successor) return { key: successor.key, at: busy.at };
    const first = inView.find(({ index }) => isStillThere(items[index]));
    return first && { key: items[first.index].key, at: first.at };
  }

  /** @param {ListProps} props */
  render({ items, draw, above }) {
    if (this.scroller.current) {
      const index = this.indexWith(document.activeElement);
      this.hadFocus = index < 0 ? undefined : { lines: this.lines, index };
      this.hadFocusAbove = index < 0 && this.scroller.current.contains(document.activeElement);
      const width = this.body.current.clientWidth || this.lines.width; // 0 while another page is shown
      if (items !== this.lines.items || width !== this.lines.width) this.rebuild(width);
    }
    this.chooseDrawn();
    const { lines, drawn: { from, to } } = this;
    const drawn = items.slice(lines.starts[from], lines.starts[to]);
    // Tab leads to the card that had the focus last, or else to the first one that begins in the window.
    const stop = [this.current, items[lines.postNear(this.top)]?.key].find((key) => drawn.some((item) => item.key === key));
    const found = this.countNew();
    return (
      <>
        <div class="posts" ref={this.scroller} onScroll={this.onScroll}>
          {above(this.enter)}
          <div class="new-posts" role="status">
            {found > 0 && <button type="button" onClick={() => this.goTo(items[lines.postFrom(0, 1)].key)}><Icon name="up" size={14} />{counted(found, 'new post')}</button>}
          </div>
          <div class="cards" ref={this.body} role="feed" aria-label="Posts" tabIndex={-1} style={{ '--columns': lines.columns }} onKeyDown={this.onKeyDown} onFocusIn={this.onFocusIn}>
            <div key="above" class="space" style={{ height: `${lines.offsets[from]}px` }} />
            {drawn.map((item) => <div key={item.key} class={item.kind === 'post' ? 'cell' : 'cell is-wide'}>{draw(item, item.key === stop)}</div>)}
            <div key="below" class="space" style={{ height: `${lines.offsets[lines.offsets.length - 1] - lines.offsets[to]}px` }} />
          </div>
        </div>
        <ToTop scroller={this.scroller} onPress={this.goToTop} />
      </>
    );
  }

  /**
   * Which lines are in the page: those near the window, and the one that is held. What is there stays as long as it is
   * enough: when nothing has changed, nothing in the page is touched.
   */
  chooseDrawn() {
    const { lines, hold, height } = this;
    const held = hold ? [lines.lineOf(lines.indexOf(hold.key))] : [];
    if (hold) this.top = lines.offsets[held[0]] - hold.at;
    if (this.isEnough() && held.every((line) => line >= this.drawn.from && line < this.drawn.to)) return;
    this.drawn = {
      from: Math.min(lines.lineAt(this.top - MARGIN), ...held),
      to: Math.max(lines.lineAt(this.top + height + MARGIN), ...held) + 1
    };
  }

  /** After drawing: measures, puts everything in its place, and draws again if the cards turn out to be too few. */
  settle = () => {
    const width = this.body.current?.clientWidth;
    if (!width) return; // another page is shown
    const { lines, drawn } = this;
    if (width !== lines.width) return this.forceUpdate();
    lines.measure(drawn.from, drawn.to, this.cells.map((cell) => cell.getBoundingClientRect().height));
    // Only once: if the estimates followed every card, the scrollbar would never stand still.
    const learns = !this.hasLearned && lines.learn();
    this.hasLearned ||= learns;
    if (this.hold) this.place(this.hold);
    this.look();
    if (this.hadFocus && (document.activeElement === document.body || !isIn(this.hadFocus.lines.items[this.hadFocus.index], lines))) this.giveFocusBack(this.hadFocus);
    this.hadFocus = undefined;
    // What stands above the list looks after its own focus, as long as anything of it is left.
    if (this.hadFocusAbove && document.activeElement === document.body) this.enter();
    this.hadFocusAbove = false;
    if (learns || this.seesNew() || !this.isEnough()) return this.forceUpdate();
    this.hold = undefined;
    if (this.goal) this.reach(this.goal);
  };

  /** Scrolls until an item stands where it was, or can be seen again if it has become too small for that. @param {{ key: Item['key'], at: number }} hold */
  place(hold) {
    const scroller = this.scroller.current;
    const box = /** @type {Element} */ (this.cellOf(hold.key)).getBoundingClientRect();
    const now = box.top - scroller.getBoundingClientRect().top;
    const before = scroller.scrollTop;
    scroller.scrollTop += now - (hold.at + box.height > SLIVER ? hold.at : AIR);
    // The ends of the list may have stopped it.
    hold.at = now - (scroller.scrollTop - before);
  }

  /** What had the focus is not in its place any more. @param {{ lines: Lines, index: number }} before */
  giveFocusBack({ lines: { items }, index }) {
    const before = items[index];
    if (isIn(before, this.lines)) {
      // When it was scrolled away, no other card gets the focus by surprise, but the keys still work.
      const cell = this.cellOf(before.key);
      return (cell ? /** @type {HTMLElement|null} */ (cell.querySelector(FOCUSABLE)) : this.body.current)?.focus({ preventScroll: true });
    }
    // The next one of the same list, or else the one before it. Only then another list.
    const posts = items.map((item, i) => ({ item, i })).filter(({ item }) => item.kind === 'post' && isIn(item, this.lines));
    const beside = posts.filter(({ item }) => before.kind === 'post' && item.kind === 'post' && item.group === before.group);
    const next = [beside, posts].flatMap((some) => some.find(({ i }) => i > index) ?? some.at(-1) ?? [])[0];
    if (next) this.goTo(next.item.key);
    else this.enter();
  }

  /** Gives the focus to the first card in the window. */
  enter = () => {
    const near = this.lines.postNear(this.top);
    if (near >= 0) this.goTo(this.lines.items[near].key);
    else this.focusFirst();
  };

  /** Gives the focus to the first thing in the page that can have it, wherever that is. */
  focusFirst() {
    (this.body.current.querySelector(FOCUSABLE) ?? this.body.current).focus({ preventScroll: true });
  }

  /** Back to the beginning, and to what stands above it. */
  goToTop = () => {
    this.scroller.current.scrollTop = 0;
    this.look();
    this.forceUpdate(() => this.focusFirst());
  };

  /** Shows an item, wherever it is, and gives it the focus. @param {Item['key']} key @param {boolean} [takesFocus] */
  goTo(key, takesFocus = true) {
    this.current = key;
    this.goal = { key, takesFocus };
    this.forceUpdate();
  }

  /** Goes to a list under the main one, and gives the focus to its heading. @param {Item['key']} key */
  begin(key) {
    this.goal = { key, takesFocus: true, isHeading: true };
    this.forceUpdate();
  }

  /** Shows the first of these items that is in the list. It gets the focus if something in the list has it. @param {Item['key'][]} keys */
  show(keys) {
    // The list may be just about to be drawn with them.
    this.forceUpdate(() => {
      const key = keys.find((one) => this.lines.indexOf(one) >= 0);
      if (key !== undefined && this.canBeMeasured) this.goTo(key, this.hasFocus);
    });
  }

  /** @param {Goal} goal */
  reach({ key, takesFocus, isHeading }) {
    const cell = this.cellOf(key);
    if (!cell) {
      this.hold = { key, at: AIR };
      return this.forceUpdate();
    }
    this.goal = undefined;
    if (isHeading) this.scroller.current.scrollTop += cell.getBoundingClientRect().top - this.scroller.current.getBoundingClientRect().top - AIR;
    else this.reveal(cell);
    if (takesFocus) cell.querySelector(FOCUSABLE)?.focus({ preventScroll: true });
  }

  /** Scrolls until an item is in view. The first cards bring back what stands above the list, if there is room for both. @param {Element} cell */
  reveal(cell) {
    const scroller = this.scroller.current;
    const box = cell.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    if (box.top < view.top + AIR || box.height > view.height) {
      const fitsBelowFilters = scroller.scrollTop + box.bottom - view.top <= view.height;
      scroller.scrollTop = fitsBelowFilters ? 0 : scroller.scrollTop + box.top - view.top - AIR;
    } else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
  }

  /** @param {FocusEvent} event */
  onFocusIn = ({ target }) => {
    const item = this.lines.items[this.indexWith(/** @type {Element} */ (target))];
    if (item?.kind !== 'post' || item.key === this.current) return;
    this.current = item.key;
    this.forceUpdate();
  };

  /** @param {KeyboardEvent} event */
  onKeyDown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const from = this.indexWith(document.activeElement);
    const near = this.lines.postNear(this.top);
    const target = this.targetOf(event.key, from < 0 ? near : from);
    if (target === undefined) return;
    event.preventDefault();
    const to = from < 0 ? near : target;
    const direction = event.key === 'ArrowDown' || event.key === 'PageDown' ? 1 : event.key === 'ArrowUp' || event.key === 'PageUp' ? -1 : 0;
    const distance = event.key.startsWith('Page') ? this.height - STEP : STEP;
    if (direction && from >= 0 && this.readOn(this.cells[from - this.first], direction * distance)) return;
    if (to >= 0) this.goTo(this.lines.items[to].key);
    else if (direction) this.scroller.current.scrollTop = direction > 0 ? this.scroller.current.scrollHeight : 0;
  };

  /** Where a key leads from an item. @param {string} key @param {number} from @returns {number|undefined} -1: there is nothing on that side; undefined: this key does not move */
  targetOf(key, from) {
    const { lines, height } = this;
    const next = lines.beyond(from, 1);
    const previous = lines.beyond(from, -1);
    const offset = lines.offsetOf(from);
    switch (key) {
      case 'ArrowDown': return next;
      case 'ArrowUp': return previous;
      case 'ArrowRight': return lines.columns > 1 ? lines.postFrom(from + 1, 1) : undefined;
      case 'ArrowLeft': return lines.columns > 1 ? lines.postFrom(from - 1, -1) : undefined;
      // As far as the window is high, but at least one line.
      case 'PageDown': return next < 0 ? -1 : Math.max(next, lines.postFrom(lines.starts[lines.lineAt(offset + height)], -1));
      case 'PageUp': return previous < 0 ? -1 : Math.min(previous, lines.postNear(offset - height));
      case 'Home': return lines.postFrom(0, 1);
      case 'End': return lines.postFrom(lines.items.length - 1, -1);
      default: return undefined;
    }
  }

  /** A card that is higher than the window is read to its end before another one has its turn. @param {Element} cell @param {number} distance @returns {boolean} whether there was more of it */
  readOn(cell, distance) {
    const box = cell.getBoundingClientRect();
    const view = this.scroller.current.getBoundingClientRect();
    const rest = distance > 0 ? box.bottom - view.bottom : view.top - box.top;
    if (box.height <= view.height || rest <= 0) return false;
    this.scroller.current.scrollTop += Math.sign(distance) * Math.min(rest + AIR, Math.abs(distance));
    return true;
  }
}

/** Whether an item is in these lines, and a post still in the same list: one that somebody has marked may have moved to another. @param {Item} item @param {Lines} lines */
function isIn(item, lines) {
  const found = lines.items[lines.indexOf(item.key)];
  return found !== undefined && (item.kind !== 'post' || found.kind !== 'post' || found.group === item.group);
}

/** The highest row in the list. @param {Item[]} items */
const newestOf = (items) => items.reduce((newest, item) => (item.kind === 'post' ? Math.max(newest, item.key) : newest), 0);
