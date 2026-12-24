/** Takes the words of a post out of a page the way a person reads them there. */
import { MAXIMUM_TEXT, shorten } from '../lib/text.js';

/**
 * What somebody is typing. It is never read, not even to compare it. The last three draw the typed text outside of
 * the field that receives it.
 */
export const TYPED = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"], .CodeMirror, .ace_editor, .monaco-editor';
/** Parts of the page that show a copy of it, beside a comment box for example. The watcher notes them. @type {WeakSet<Node>} */
const drafts = new WeakSet();
let hasDrafts = false;
/** Parts of a page that are not words of an author. A link within a paragraph is, and a card with a headline, whatever the page calls it. */
export const NOT_TEXT = `${TYPED}, form:not(:has(h1, main, article)), button, [role="button"]:not(p a[href]:not([href^="#"]), :has(h2, h3, h4)), [role="toolbar"], [role="menu"], [role="dialog"], script, style, noscript, template, svg, canvas, iframe, video, audio, object, [hidden], details:not([open]) > :not(summary)`;
const SEE_MORE = /^\s*(?:(?:…|\.{3}|\()\s*(?:more|less)|(?:…|\.{3})?\s*(?:(?:see|show|read|view)\s+(?:more|less)|continue reading))\W*$/i;
/** Sites show emoji as small pictures; the character is their alternative text. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3|\p{Emoji_Modifier}|\u200D|\uFE0F)+$/u;
/** Characters without a shape, and those of fonts that draw icons. */
const INVISIBLE = /[\u200B\u2060\uFEFF\u00AD\p{Private_Use}]/gu;
/** A blank line separates these from what stands around them; other blocks begin a new line. */
const PARAGRAPHS = new Set(['BLOCKQUOTE', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'OL', 'P', 'PRE', 'TABLE', 'UL']);
/** Longer texts are cut, so what follows this many characters is not read. */
const ENOUGH = MAXIMUM_TEXT * 2;

/** @param {Node} node */
export function noteDraft(node) {
  drafts.add(node);
  hasDrafts = true;
}

/** @param {Node} node */
export const isDraft = (node) => hasDrafts && drafts.has(node);

/** Whether an element is, or stands in, what somebody is typing or a copy of it. @param {Element} element */
export function isTyped(element) {
  if (element.closest(TYPED)) return true;
  for (let around = hasDrafts ? element : null; around; around = around.parentElement) if (drafts.has(around)) return true;
  return false;
}

/**
 * @param {Element|null|undefined} root
 * @param {{ without?: string|((part: Element) => boolean) }} [options]
 *   parts that belong to somebody else, a quoted post or comments: their selector, or a test
 * @returns {string} the lines a person sees, '' when there is nothing to read
 */
export function textOf(root, { without = '' } = {}) {
  if (!root || isTyped(root)) return '';
  const rootStyle = getComputedStyle(root);
  if (rootStyle.display !== 'contents' && !root.checkVisibility({ visibilityProperty: true })) return '';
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
    for (const node of element.childNodes) {
      if (length > ENOUGH) return;
      if (isDraft(node)) continue;
      if (node.nodeType === Node.ELEMENT_NODE) read(/** @type {Element} */ (node));
      else if (node.nodeType === Node.TEXT_NODE && style.fontSize !== '0px') {
        const words = /** @type {Text} */ (node).data;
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
    if (isUnseen(style) || (!element.firstElementChild && SEE_MORE.test(element.textContent))) return;
    if (isInLine(element)) {
      // Between the entries of a list in one line stands a dot, or a comma, that only its style shows.
      if (parseFloat(style.marginLeft) > 1 || element.tagName === 'LI') write(' ');
      // The lines inside a box that stands in a line are its own.
      if (style.display.startsWith('inline-')) writeLines(textOf(element, { without }));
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

/** Whether a person can see what an element holds. @param {Element} element */
export function isShown(element) {
  return element.checkVisibility({ visibilityProperty: true }) && !isUnseen(getComputedStyle(element));
}

/** Whether an element stands in a line of text. @param {Element} element */
export function isInLine(element) {
  const { display } = getComputedStyle(element);
  return display === '' || display === 'contents' || display.startsWith('inline') || display.startsWith('ruby');
}

/** Text for screen readers only: it repeats what stands beside it, or is a label. @param {CSSStyleDeclaration} style */
function isUnseen(style) {
  if (style.display === 'none' || style.visibility === 'hidden') return true;
  const isCut = style.overflow === 'hidden' || style.overflow === 'clip';
  return (isCut && [style.width, style.height].some((size) => parseFloat(size) <= 1)) || [style.left, style.top].some((place) => parseFloat(place) < -900);
}
