/**
 * Finds the editors of a page, and what the page shows of a draft. A draft looks like any other text, so it is known by
 * its place: what belongs to a field is decided when the field is first seen, and stays closed (closed.js) as long as
 * the page is open, also when a preview has taken the field away.
 */
import { close, EDITOR, FIELD, holds, isClosed, isInClosed, kindOf, LONG_FIELD, openAround, TYPED } from './closed.js';

/** @typedef {import('./closed.js').Kind} Kind */

/** Milliseconds after a key, or a press on a button of an editor, in which a page may still be drawing what was typed. */
const DRAWING_WAIT = 2_000;
/** What a page shows after a key in one of these is what it has found, and no copy of a draft. */
const FINDS = 'select, [role="search"] *, input:is([type="search"], [role="searchbox"], [role="combobox"], [aria-autocomplete], [name="q"], [name*="search" i], [id*="search" i], [class*="search" i], [placeholder*="search" i], [name*="filter" i], [placeholder*="filter" i])';
/** The date of a post that leads to its own page. */
const DATED_LINK = 'a[href] time, time a[href]';
/** What a page shows of other people's words, and hardly ever of a draft that it has restored. */
const DATED = 'time, relative-time, [role="article"], [role="feed"]';
/** A draft may quote a post together with its date. */
const QUOTATION = 'blockquote, q, aside, [class*="quote" i], [class*="embed" i], [class*="onebox" i]';

const FORM = `form, fieldset, dialog, [role="dialog"], [role="form"], ${EDITOR}`;
const BUTTON = 'button, [role="button"], [role="tab"], input:is([type="submit"], [type="button"]), a:is([href^="#"], :not([href]))';
/** A form that holds one of these is a whole page. */
const PAGE = 'main, [role="main"], [role="feed"], nav a[href]:not([href^="#"])';
const HEADING = ':is(h2, h3, h4, h5, h6)';
/** What somebody has published. */
const PUBLISHED = `article, time, relative-time, ${HEADING} a[href], a[href] ${HEADING}`;
/** What belongs to the page or to somebody else: an editor without a form never reaches as far. */
const OTHERS = `h1, main, [role="main"], [role="article"], [role="feed"], [role="log"], ${PUBLISHED}`;
const LIST_NAME = /(?:^|[-_ ])(?:comments|replies|feed|stream|timeline|thread|posts|stories|articles|results|messages|items|list)(?=$|[-_ ])/i;
/** Nor does it grow beyond these. */
const BEYOND = 'html, body, main, article, header, footer, nav, aside, ul, ol, dl, table, tbody, tr, [role="main"], [role="article"], [role="feed"], [role="list"], [role="log"]';
const PREVIEW = /preview/i;
/** What is no place for a preview when it is empty. */
const SMALL = 'a, b, br, em, hr, i, img, label, li, link, meta, small, span, strong, wbr';
/** The text of these says nothing about what stands around a field, or somebody has typed it. */
const NO_WORDS = `${TYPED}, ${BUTTON}, label, legend, script, style, noscript, template, svg`;
/** Shorter pieces of text are labels. Fewer characters than HINTS in front of a field are its hints, and nothing that somebody has published. */
const LABEL = 20;
const HINTS = 120;
const SIDES = /** @type {const} */ (['previousSibling', 'nextSibling']);

/**
 * Follows a page and closes its editors.
 * @param {string} posts   selector of the posts that the reader knows, '' if it has to find them
 */
export function watchEditors(posts) {
  /** The page on which something was closed, for sites that change their pages in place. @type {WeakMap<Node, string>} */
  const closedOn = new WeakMap();
  /** What holds something closed, and more. @type {WeakSet<Node>} */
  const neighbourhoods = new WeakSet();
  /** What was looked at around some field. @type {WeakSet<Element>} */
  const climbed = new WeakSet();
  /** An editor in a frame that has the focus: its keys are not heard here. @type {Element|null} */
  let frame = null;
  let writtenAt = -Infinity;
  let writtenOn = '';
  let hasClosed = false;

  /** @param {Node} part */
  const isPost = (part) => (posts ? part instanceof Element && holds(part, posts) : holdsOutside(part, DATED_LINK, QUOTATION));

  /** @param {Node} part @param {Kind} kind */
  function closeHere(part, kind) {
    close(part, kind);
    closedOn.set(part, pageNow());
    if (part.parentNode) neighbourhoods.add(part.parentNode);
    hasClosed = true;
  }

  /**
   * Closes a field with its form, or with the small window that it stands in. Without them, what stands around it up to
   * its first button belongs to it, and so do the empty places beside that: they are for its preview.
   * @param {Element} field
   */
  function closeAround(field) {
    const box = formOf(field) ?? field;
    closeHere(field, 'editor');
    closeHere(box, 'editor');
    const overlay = smallWindowAround(box);
    if (overlay) return closeHere(overlay, 'editor');
    let inner = box;
    let hasButton = holds(box, BUTTON);
    let isAlone = box === field && isOnPage(field);
    let words = 0;
    /** @type {Element[]} */
    const wrappers = [];
    for (let around = box.parentElement; around && !hasButton; around = around.parentElement) {
      if (climbed.has(around) || around.matches(BEYOND) || isPost(around)) break;
      climbed.add(around);
      const parts = Array.from(around.childNodes).filter((part) => part !== inner);
      const roles = new Map(parts.map((part) => [part, roleOf(part, field)]));
      const texts = parts.filter((part) => roles.get(part) === 'words');
      const below = texts.filter((part) => !isBefore(part, inner));
      words += texts.reduce((sum, part) => sum + (below.includes(part) ? 0 : wordsIn(part)), 0);
      // One box with words right below a field may show an earlier draft. All others were written by somebody else.
      if (parts.some((part) => roles.get(part) === 'others') || below.length > (isAlone ? 1 : 0) || words >= HINTS) break;
      inner = around;
      wrappers.push(around);
      hasButton = parts.some((part) => part instanceof Element && holds(part, BUTTON));
      const hasPlace = below.length > 0 || parts.some((part) => roles.get(part) === 'place' || roles.get(part) === 'hidden');
      if (hasButton || hasPlace) for (const wrapper of wrappers.splice(0)) closeHere(wrapper, 'guess');
      isAlone &&= parts.every((part) => part instanceof Element ? !holds(part, FIELD) && part.textContent.trim() === '' : part.nodeValue?.trim() === '');
    }
    // Directly in the page stand empty places of all kinds, and fields that only a script uses.
    if (inner.parentElement === document.body && !(isClosed(inner) && inner.checkVisibility())) return;
    for (const place of placesBeside(inner, field)) closeHere(place, 'guess');
  }

  /** The largest form or dialog around a field that is not a whole page. @param {Element} field */
  function formOf(field) {
    let form = /** @type {Element|null} */ (null);
    for (let around = field.parentElement?.closest(FORM); around; around = around.parentElement?.closest(FORM)) {
      if (!around.matches(EDITOR) && isWholePage(around, field)) break;
      form = around;
    }
    return form;
  }

  /** @param {Element} form @param {Element} field */
  function isWholePage(form, field) {
    const above = Array.from(form.querySelectorAll(PUBLISHED)).filter((part) => isBefore(part, field) && !part.closest(TYPED));
    // One date alone may say when the draft was saved.
    const hasPosts = above.length > 1 || above.some((part) => part.matches('article'));
    return isPost(form) || form.querySelector(PAGE) !== null || hasPosts || wordsIn(form, field) >= HINTS;
  }

  /** The small window that lies over the page around an editor, as that of a chat: everything in it was said by the one who writes, or to them. @param {Element} box */
  function smallWindowAround(box) {
    let around = /** @type {Element|null} */ (box);
    while (around && getComputedStyle(around).position !== 'fixed') around = around.parentElement;
    if (!around || (posts && isPost(around))) return null;
    const { width, height } = around.getBoundingClientRect();
    const isSmall = width > 0 && height > 0 && (width <= innerWidth / 2 || height <= innerHeight / 2);
    return isSmall || !around.checkVisibility() ? around : null;
  }

  /** Closes the editors of a part of the page. @param {Element} part */
  function noteFields(part) {
    const fields = Array.from(part.querySelectorAll(LONG_FIELD));
    if (part.matches(LONG_FIELD)) fields.unshift(part);
    for (const field of fields) {
      const { parentElement } = field;
      if (parentElement?.closest(LONG_FIELD) || isInEditor(parentElement)) closeHere(field, 'editor');
      else if (!isClosed(field) || !parentElement || !isInClosed(parentElement)) closeAround(field);
    }
  }

  /** Whether a part that the page has taken away was a field with what belongs to it, and nothing more. @param {Node} part */
  function wasEditor(part) {
    const isOne = kindOf(part) === 'editor';
    const editor = isOne ? part : part instanceof Element ? Array.from(part.querySelectorAll(LONG_FIELD)).find(isClosed) : null;
    // The next page of a site takes the place of the one before it.
    if (!editor || closedOn.get(editor) !== pageNow()) return false;
    return isOne || !(isPost(part) || isOthers(part) || wordsIn(part) >= HINTS);
  }

  /** Whether only buttons and labels stand between a part and an editor, or what was just drawn there. @param {Node} part @param {Set<Node>} drawn */
  function isBesideEditor(part, drawn) {
    if (!part.parentNode || !neighbourhoods.has(part.parentNode)) return false;
    return SIDES.some((side) => {
      for (let other = part[side]; other; other = other[side]) {
        if (isClosed(other)) return kindOf(other) !== 'draft' || drawn.has(other);
        if (wordsIn(other) > 0 || isOthers(other)) return false;
      }
      return false;
    });
  }

  /**
   * Whether a part is no draft, although it has come in at the time or at the place of one. On a site that nobody has
   * described, a preview may be drawn like the posts there, date and all.
   * @param {Node} part
   * @param {boolean} isNear   to an editor
   * @param {boolean} isWriting
   */
  function isPublished(part, isNear, isWriting) {
    if (posts || !isNear) return isPost(part);
    return !isWriting && holdsOutside(part, DATED, QUOTATION);
  }

  return {
    noteFields,

    /**
     * What a page changes while somebody is writing shows what they write, as a preview does. So does what it puts in
     * the place of that later, or in the place of a field, or right beside one. A post that comes in does not.
     * @param {MutationRecord[]} records
     */
    noteChanges(records) {
      for (const { type, target, addedNodes } of records) {
        for (const part of type === 'attributes' ? [target] : addedNodes) if (part instanceof Element) noteFields(part);
      }
      if (frame) writtenAt = performance.now();
      const isWriting = performance.now() - writtenAt < DRAWING_WAIT;
      if (!isWriting && !hasClosed) return;
      const isField = (/** @type {Node} */ part) => part instanceof Element && holds(part, LONG_FIELD);
      const withNewField = new Set(records.filter(({ addedNodes }) => Array.from(addedNodes).some(isField)).map(({ target }) => target));
      const gaps = records.filter(({ target, removedNodes }) => !withNewField.has(target) && Array.from(removedNodes).some(wasEditor));
      const wasClosed = (/** @type {Node} */ part) => isClosed(part) && closedOn.get(part) === pageNow();
      const redrawn = new Set(records.filter(({ removedNodes }) => Array.from(removedNodes).some(wasClosed)).map(({ target }) => target));
      /** @type {Set<Node>} */
      const drawn = new Set();
      for (const { type, target, addedNodes, previousSibling, nextSibling } of records) {
        if (type === 'characterData' && isWriting) closeHere(target, 'draft');
        if (addedNodes.length === 0) continue;
        const isInside = isInClosed(target);
        const gapsHere = gaps.filter((gap) => gap.target === target);
        for (const part of addedNodes) {
          // A page may put something beside an editor before it takes the editor away.
          const isInPlace = gapsHere.some((gap) => gap.previousSibling === previousSibling || gap.nextSibling === nextSibling || gap.previousSibling === part || gap.nextSibling === part);
          const isNear = isInPlace || isInside || isClosed(part) || isBesideEditor(part, drawn);
          if (!isNear && !isWriting && !redrawn.has(target)) continue;
          if (isPublished(part, isNear, isWriting || isInPlace)) openAround(part);
          else {
            closeHere(part, isInPlace ? 'editor' : 'draft');
            drawn.add(part);
          }
        }
      }
    },

    /** Remembers when and where something was typed, and nothing of it. @param {Event} event */
    noteKey(event) {
      const [field] = event.composedPath();
      // A box that is ticked reports itself, too, but not as something typed.
      const isKey = event instanceof InputEvent || !(field instanceof HTMLInputElement);
      if (!isKey || !(field instanceof Element) || field.matches(FINDS)) return;
      writtenAt = performance.now();
      const place = inPage(field);
      if (place.matches('input, select')) return;
      writtenOn = pageNow();
      // Nothing in the page may have said that one can write there.
      if (!isInClosed(place)) closeAround(place);
      for (let around = /** @type {Element|null} */ (place); around; around = around.parentElement) if (closedOn.has(around)) closedOn.set(around, writtenOn);
    },

    /** "Preview" shows what was typed before, and may stand anywhere on the page. @param {Event} event */
    noteClick(event) {
      const [part] = event.composedPath();
      if (!(part instanceof Element) || part.closest(FIELD)) return;
      const isButton = writtenOn === pageNow() && part.closest(BUTTON) !== null;
      if (isButton || isInClosed(inPage(part))) writtenAt = performance.now();
    },

    /** The page has lost the focus, perhaps to a frame, or has it back. */
    noteFocus() {
      if (frame) writtenAt = performance.now();
      frame = editorFrame();
      if (frame) closeAround(frame);
    }
  };
}

/** What tells one page of a site from the next. An editor may change the address of its page while somebody writes. @returns {string} */
function pageNow() {
  return /** @type {any} */ (globalThis).navigation?.currentEntry?.key ?? location.pathname;
}

/** The element of the page that holds a field, which may be in a shadow root. @param {Element} field @returns {Element} */
function inPage(field) {
  const root = field.getRootNode();
  return root instanceof ShadowRoot ? inPage(root.host) : field;
}

/** The frame that has the focus, if somebody can write in it. */
function editorFrame() {
  const { activeElement } = document;
  if (!(activeElement instanceof HTMLIFrameElement)) return null;
  try {
    const inside = activeElement.contentDocument;
    const isEditor = inside?.designMode === 'on' || inside?.body?.isContentEditable || inside?.activeElement?.matches(LONG_FIELD);
    return isEditor ? activeElement : null;
  } catch {
    return null; // it belongs to another site
  }
}

/** Whether a field is drawn on the page, and is not one that only a script uses. @param {Element} field */
function isOnPage(field) {
  const { left, top } = getComputedStyle(field);
  return field.checkVisibility({ opacityProperty: true }) && ![left, top].some((place) => parseFloat(place) < -900);
}

/** @param {Node|null} part */
function isInEditor(part) {
  let around = part;
  while (around && kindOf(around) !== 'editor') around = around.parentNode;
  return around !== null;
}

/** @param {Node} one @param {Node} other */
function isBefore(one, other) {
  return Boolean(other.compareDocumentPosition(one) & Node.DOCUMENT_POSITION_PRECEDING);
}

/** Whether a part is, or holds, something that stands in no box of a certain kind. @param {Node} part @param {string} selector @param {string} box */
function holdsOutside(part, selector, box) {
  if (!(part instanceof Element)) return false;
  return [part, ...part.querySelectorAll(selector)].some((one) => one.matches(selector) && !one.closest(box));
}

/** Whether a part belongs to the page or to somebody else. A title that is being typed does not. @param {Node} part */
const isOthers = (part) => holdsOutside(part, OTHERS, TYPED);

/** @typedef {'others'|'place'|'hidden'|'words'|'label'} Role   place: for a preview, empty or not. hidden: words that nobody can see now */

/** What a part of the page is to a field that it stands beside. @param {Node} part @param {Element} field @returns {Role} */
function roleOf(part, field) {
  const hasWords = wordsIn(part) > 0;
  if (!(part instanceof Element)) return hasWords ? 'words' : 'label';
  const name = `${part.getAttribute('class') ?? ''} ${part.id}`;
  if (PREVIEW.test(name) && !part.matches(BUTTON)) return 'place';
  if ((hasWords || holds(part, 'h1, article')) && (part.matches('[aria-hidden="true"]') || isCopyOf(part, field))) return 'place';
  if (isOthers(part) || (LIST_NAME.test(name) && (hasWords || !holds(part, BUTTON)))) return 'others';
  if (hasWords) return part.checkVisibility() ? 'words' : 'hidden';
  return holds(part, `${FIELD}, ${BUTTON}, img, svg, script, style`) || part.matches(SMALL) || part.textContent.trim() !== '' ? 'label' : 'place';
}

/** The places right beside an element, with only buttons and labels between. @param {Element} element @param {Element} field */
function placesBeside(element, field) {
  /** @type {Node[]} */
  const places = [];
  for (const side of SIDES) {
    for (let part = element[side]; part; part = part[side]) {
      const role = roleOf(part, field);
      if (role === 'others' || role === 'words' || (part instanceof Element && holds(part, LONG_FIELD))) break;
      if (role === 'place') places.push(part);
    }
  }
  return places;
}

/**
 * Whether a part lies over a field, as a copy in colour does, or stands beside a large one like the other half of a
 * window that shows what the first half says.
 * @param {Element} part
 * @param {Element} field
 */
function isCopyOf(part, field) {
  const [copy, own] = [part.getBoundingClientRect(), field.getBoundingClientRect()];
  if (own.width === 0 || own.height === 0) return false;
  const width = Math.min(copy.right, own.right) - Math.max(copy.left, own.left);
  const height = Math.min(copy.bottom, own.bottom) - Math.max(copy.top, own.top);
  if (width > 0 && height > 0) return width * height > 0.8 * own.width * own.height;
  return height > 0 && own.height >= innerHeight / 3 && own.width >= copy.width / 2;
}

/**
 * How many characters of running text a part holds, counted up to HINTS.
 * @param {Node} part
 * @param {Element} [field]   what follows this field does not count
 */
function wordsIn(part, field) {
  const isLeftOut = (/** @type {Node} */ node) => node instanceof Element && !(field && node.contains(field)) && node.matches(NO_WORDS);
  if (isLeftOut(part)) return 0;
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => (isLeftOut(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  let sum = 0;
  for (let node = /** @type {Node|null} */ (part); node && node !== field && sum < HINTS; node = walker.nextNode()) {
    const length = node instanceof Text ? node.data.trim().length : 0;
    if (length >= LABEL) sum += length;
  }
  return sum;
}
