/**
 * Where everything in a long list is, although only the part near the window is drawn. Pure.
 *
 * What was drawn is measured. The height of everything else is estimated from the length of its text: a card is so many
 * lines high, and what stands around the text is about as high as on the first cards that were drawn.
 */

/** @typedef {import('./items.js').Item} Item */

/** A card is at least this wide, and at most four stand side by side (docs/DESIGN.md D-7). In pixels. */
const CARD_WIDTH = 300;
const GAP = 12;
const MOST_COLUMNS = 4;
/** A closed card shows this many lines of text (panel/styles/posts.css). */
const MOST_TEXT_LINES = 4;
const TEXT_LINE = 19.5;
const CHARACTER = 7;
/** What stands around the text of a card, until cards were measured, and the height of anything that is not a card. */
const AROUND_TEXT = 110;
const OTHER = 50;

/** The items in lines of one to four, and how far down every line is. */
export class Lines {
  /**
   * @param {Item[]} items   at least one
   * @param {number} width   of the list
   * @param {{ measured: Map<Item['key'], number>, aroundText: number }} [heights]   what is known from earlier lists of this width
   */
  constructor(items, width, heights = { measured: new Map(), aroundText: AROUND_TEXT }) {
    this.items = items;
    this.width = width;
    this.heights = heights;
    this.columns = Math.max(1, Math.min(MOST_COLUMNS, Math.floor((width + GAP) / (CARD_WIDTH + GAP))));
    this.charactersInLine = ((width + GAP) / this.columns - GAP) / CHARACTER;
    /** The first item of every line, and at the end the number of items. @type {number[]} */
    this.starts = [];
    for (let i = 0, start = 0; i < items.length; i++) {
      const isBeside = i > 0 && i - start < this.columns && items[i].kind === 'post' && items[start].kind === 'post';
      if (isBeside) continue;
      this.starts.push(i);
      start = i;
    }
    this.starts.push(items.length);
    /** How far down every line begins, and at the end the height of the whole list. */
    this.offsets = new Float64Array(this.starts.length);
    this.addUp(0, this.starts.length - 1);
    /** @type {Map<Item['key'], number>|undefined} */
    this.indexes = undefined;
  }

  /** @param {Item} item */
  heightOf(item) {
    const estimate = item.kind === 'post' ? Math.round(this.textHeightOf(item) + this.heights.aroundText) : OTHER;
    return this.heights.measured.get(item.key) ?? estimate;
  }

  /** As far as one can tell without drawing it. @param {import('./items.js').PostItem} item */
  textHeightOf(item) {
    return Math.min(MOST_TEXT_LINES, Math.ceil(item.room / this.charactersInLine)) * TEXT_LINE;
  }

  /** Sets where the lines below some lines begin. @param {number} from @param {number} to   the first line that stays */
  addUp(from, to) {
    for (let line = from; line < to; line++) {
      let height = 0;
      for (let i = this.starts[line]; i < this.starts[line + 1]; i++) height = Math.max(height, this.heightOf(this.items[i]));
      this.offsets[line + 1] = this.offsets[line] + height;
    }
  }

  /**
   * Takes over the heights of some lines that are drawn. Everything below them moves.
   * @param {number} from @param {number} to @param {number[]} heights   of their items
   */
  measure(from, to, heights) {
    // In 64ths of a pixel, as browsers count: then sums are exact, and the same list always has the same height.
    heights.forEach((height, i) => this.heights.measured.set(this.items[this.starts[from] + i].key, Math.round(height * 64) / 64));
    const before = this.offsets[to];
    this.addUp(from, to);
    const moved = this.offsets[to] - before;
    if (moved) for (let line = to + 1; line < this.offsets.length; line++) this.offsets[line] += moved;
  }

  /** Learns from the measured cards what stands around the text, and estimates everything again. @returns {boolean} whether there were any */
  learn() {
    let total = 0;
    let cards = 0;
    for (const item of this.items) {
      const height = item.kind === 'post' && this.heights.measured.get(item.key);
      if (!height) continue;
      total += height - this.textHeightOf(item);
      cards++;
    }
    if (!cards) return false;
    this.heights.aroundText = total / cards;
    this.addUp(0, this.starts.length - 1);
    return true;
  }

  /** The line at a place, or the nearest one. @param {number} place */
  lineAt(place) {
    return Math.min(this.starts.length - 2, lastUpTo(this.offsets, place));
  }

  /** @param {number} index of an item */
  lineOf(index) {
    return lastUpTo(this.starts, index);
  }

  /** How far down an item is. @param {number} index */
  offsetOf(index) {
    return this.offsets[this.lineOf(index)];
  }

  /** @param {Item['key']} key @returns {number} -1 when it is not in the list */
  indexOf(key) {
    if (!this.indexes) {
      this.indexes = new Map();
      for (let i = 0; i < this.items.length; i++) this.indexes.set(this.items[i].key, i);
    }
    return this.indexes.get(key) ?? -1;
  }

  /** The nearest post, beginning with the item itself. @param {number} index @param {1|-1} direction @returns {number} -1 when there is none */
  postFrom(index, direction) {
    for (let i = index; i >= 0 && i < this.items.length; i += direction) if (this.items[i].kind === 'post') return i;
    return -1;
  }

  /** The first post that begins at a place or below it, or else the last one. @param {number} place @returns {number} -1 when there are no posts */
  postNear(place) {
    const line = this.lineAt(place);
    const below = this.postFrom(this.starts[this.offsets[line] < place ? line + 1 : line], 1);
    return below < 0 ? this.postFrom(this.items.length - 1, -1) : below;
  }

  /** What an arrow key reaches in the next or the last line: the post in the same column, or a line with a button. @param {number} index @param {1|-1} direction @returns {number} -1 when there is nothing */
  beyond(index, direction) {
    const line = this.lineOf(index);
    for (let next = line + direction; next >= 0 && next < this.starts.length - 1; next += direction) {
      const start = this.starts[next];
      if (this.items[start].kind !== 'day') return Math.min(start + index - this.starts[line], this.starts[next + 1] - 1);
    }
    return -1;
  }
}

/** The last place in a rising list whose value is not above another one, or 0. @param {ArrayLike<number>} values @param {number} value */
function lastUpTo(values, value) {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (values[middle] <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}
