/** Takes the words of a post out of a page the way a person reads them there. */
import { MAXIMUM_TEXT, shorten } from '../lib/text.js';
import { isClosed, isEditable, isInSlotOfField, isTyped, TYPED } from './closed.js';

/** Parts of a page that are not words of an author. A link within a paragraph is, and a card with a headline, whatever the page calls it. */
export const NOT_TEXT = `${TYPED}, form:not(:has(h1, main, article)), button, [role="button"]:not(p a[href]:not([href^="#"]), :has(h2, h3, h4)), [role="toolbar"], [role="menu"], [role="dialog"], script, style, noscript, template, svg, canvas, iframe, video, audio, object, rt, rp, [hidden], details:not([open]) > :not(summary:first-of-type)`;
const SEE_MORE = /^\s*(?:(?:…|\.{3}|\()\s*(?:more|less)|(?:…|\.{3})?\s*(?:(?:see|show|read|view)\s+(?:more|less)|continue reading))\W*$/i;
/** Sites show emoji as small pictures; the character is their alternative text. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3|\p{Emoji_Modifier}|\u200D|\uFE0F)+$/u;
/** Characters without a shape, and those of fonts that draw icons. */
const INVISIBLE = /[\u200B\u2060\uFEFF\u00AD\p{Private_Use}]/gu;
/** What some pages show large at the side of the first lines. */
const FIRST_LETTER = /^\s*["“„«‘]?\p{Lu}\s*$/u;
/** A blank line separates these from what stands around them; other blocks begin a new line. */
const PARAGRAPHS = new Set(['BLOCKQUOTE', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'OL', 'P', 'PRE', 'TABLE', 'UL']);
/** Longer texts are cut, so what follows this many characters is not read. */
const ENOUGH = MAXIMUM_TEXT * 2;
/** A colour that nobody can see. */
const COLOURLESS = /^rgba\(.*, 0\)$|\/ 0\)$/;

/** Whether something transparent was left out since somebody began to read. */
let hasTransparent = false;

/**
 * Reads something, and says whether words were left out because they are transparent: their page may be letting them
 * appear at this moment.
 * @template Result
 * @param {() => Result} read
 */
export function noticeTransparent(read) {
  hasTransparent = false;
  return { result: read(), hasTransparent };
}

/**
 * @param {Element|null|undefined} root
 * @param {{ without?: string|((part: Element) => boolean), evenTransparent?: boolean }} [options]
 *   without: parts that belong to somebody else, a quoted post or comments: their selector, or a test.
 *   evenTransparent: for those who look for posts, which may be about to appear. Who reads them takes only what can be seen
 * @returns {string} the lines a person sees, '' when there is nothing to read
 */
export function textOf(root, { without = '', evenTransparent = false } = {}) {
  if (!root || isTyped(root)) return '';
  const rootStyle = getComputedStyle(root);
  if (rootStyle.display !== 'contents' && !root.checkVisibility({ visibilityProperty: true, opacityProperty: !evenTransparent })) {
    hasTransparent ||= root.checkVisibility();
    return '';
  }
  const isLeftOut = typeof without === 'function' ? without : (/** @type {Element} */ part) => without !== '' && part.matches(without);
  const lines = [''];
  let length = 0;

  const write = (/** @type {string} */ words) => {
    lines[lines.length - 1] += words;
    length += words.length;
  };
  const writeLines = (/** @type {string} */ words) => words.split('\n').forEach((line, i) => {
    if (i) lines.push('');
    write(line);
  });
  const endLine = () => {
    if (lines.at(-1)?.trim()) lines.push('');
  };
  const endParagraph = () => {
    endLine();
    if (lines.at(-2)?.trim()) lines.push('');
  };

  /** @param {Element} element @param {CSSStyleDeclaration} style */
  const readInside = (element, style) => {
    const hasNoWords = isFolded(element) || style.fontSize === '0px';
    let canBeSeen = evenTransparent;
    for (const node of element.childNodes) {
      if (length > ENOUGH) return;
      if (isClosed(node) || isInSlotOfField(/** @type {Element|Text} */ (node))) continue;
      if (node.nodeType === Node.ELEMENT_NODE) read(/** @type {Element} */ (node));
      else if (node.nodeType === Node.TEXT_NODE && !hasNoWords) {
        const words = /** @type {Text} */ (node).data;
        if (words.trim() && !(canBeSeen ||= hasColour(element, style))) continue;
        if (style.whiteSpace.startsWith('pre')) writeLines(words);
        else write(words.replace(/\s+/g, ' '));
      }
    }
  };

  /** @param {Element} element */
  const read = (element) => {
    if (element.matches(NOT_TEXT) || isLeftOut(element)) return;
    if (element.tagName === 'BR') {
      lines.push('');
      return;
    }
    if (element.tagName === 'IMG') {
      const alternative = element.getAttribute('alt') ?? '';
      if (EMOJI.test(alternative)) write(alternative);
      return;
    }
    const style = getComputedStyle(element);
    if (isEditable(style) || isUnseen(element, style) || (!element.firstElementChild && SEE_MORE.test(element.textContent))) return;
    if (style.opacity === '0' && !evenTransparent) {
      hasTransparent = true;
      return;
    }
    if (style.getPropertyValue('float') === 'left' && FIRST_LETTER.test(element.textContent)) {
      write(element.textContent.trim());
      return;
    }
    if (isInLine(element, style)) {
      // Between the entries of a list in one line stands a dot, or a comma, that only its style shows.
      if (parseFloat(style.marginLeft) > 1 || element.tagName === 'LI') write(' ');
      // The lines inside a box that stands in a line are its own.
      if (style.display.startsWith('inline-')) writeLines(textOf(element, { without, evenTransparent }));
      else readInside(element, style);
      if (parseFloat(style.marginRight) > 1) write(' ');
    } else {
      const end = style.display === 'table-cell' ? () => write(' ') : PARAGRAPHS.has(element.tagName) ? endParagraph : endLine;
      end();
      readInside(element, style);
      end();
    }
  };

  readInside(root, rootStyle);
  return shorten(lines.map((line) => line.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim());
}

/** Whether an element shows words that somebody has published, or will show them in a moment. Nobody can write there. @param {Element} element */
export function isShown(element) {
  const style = getComputedStyle(element);
  return !isFolded(element) && element.checkVisibility({ visibilityProperty: true }) && !isUnseen(element, style) && !isEditable(style);
}

/** Whether an element stands in a line of text. @param {Element} element */
export function isInLine(element, { display } = getComputedStyle(element)) {
  return display === '' || display === 'contents' || display.startsWith('inline') || display.startsWith('ruby');
}

/** Whether only the headline of a box can be seen. @param {Element} element */
const isFolded = (element) => element.localName === 'details' && !element.hasAttribute('open');

/** Whether an element has no place on the screen. Text for screen readers only has none: it repeats what stands beside it, or is a label. @param {Element} element */
export function isUnseen(element, style = getComputedStyle(element)) {
  if (style.display === 'none' || style.visibility === 'hidden') return true;
  // What a component of the page was given and does not show has no style at all.
  if (style.display === '' && !element.checkVisibility()) return true;
  const { overflow, clipPath, position } = style;
  if ((overflow === 'hidden' || overflow === 'clip') && [style.width, style.height].some((size) => parseFloat(size) <= 1)) return true;
  if (clipPath !== 'none' && clipPath !== '' && leavesNothing(clipPath)) return true;
  if (position === 'static' || position === '') return false;
  if (/^rect\((-?[\d.]+px), \1, \1, \1\)$/.test(style.clip)) return true;
  // The browser also works out the sides that a page says nothing about: a large box reaches far beyond a small one around it.
  const isPlacedBy = (/** @type {string} */ side) => String(element.computedStyleMap?.().get(side)) !== 'auto';
  return /** @type {const} */ (['left', 'right', 'top']).some((side) => parseFloat(style[side]) < -900 && isPlacedBy(side));
}

/** Whether a shape that is cut out of an element holds nothing of it. @param {string} shape */
function leavesNothing(shape) {
  const [, kind, measures] = /^([a-z]+)\((.*?)(?: round .*)?\)$/.exec(shape) ?? [];
  if (kind === 'inset') {
    const [top, right = top, bottom = top, left = right] = measures.split(' ').map((side) => (side.endsWith('%') ? parseFloat(side) : 0));
    return top + bottom >= 100 || left + right >= 100;
  }
  return kind === 'polygon' ? new Set(measures.split(', ')).size < 3 : (kind === 'circle' || kind === 'ellipse') && /^0(?:px|%)/.test(measures);
}

/** Whether letters have a colour or an outline, or the background of a box around them shines through. @param {Element} element @param {CSSStyleDeclaration} style */
function hasColour(element, style) {
  if (!COLOURLESS.test(style.getPropertyValue('-webkit-text-fill-color')) || parseFloat(style.getPropertyValue('-webkit-text-stroke-width')) > 0) return true;
  let around = /** @type {Element|null} */ (element);
  while (around && !getComputedStyle(around).backgroundClip.includes('text')) around = around.parentElement;
  return around !== null;
}
