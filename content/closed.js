/**
 * What is never read: the fields of a page, the editors they stand in, and what the page shows of a draft. A part of the
 * page is closed here, in memory (content/editors.js finds out which). Nothing is written into the page, and what a
 * field holds is never looked at.
 */

/** Every field. The last ones draw the typed text outside of the field that receives it. */
export const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"], .CodeMirror, .cm-editor, .ace_editor, .monaco-editor';
/** What well-known editors and their previews are called: a page may open with a draft in them, and without a field. */
export const EDITOR = [
  '#reply-control, .d-editor, .ReplyPlaceholder', // Discourse, Flarum
  '.wmd-preview, .js-preview-body, .js-preview-panel, .md-preview-holder, [data-tab-panel="markdown-previewer"]', // Stack Exchange, GitHub, GitLab, Gitea
  '.crayons-article-form, shreddit-composer, .usertext-edit, .livePreview, #wikiPreview', // dev.to, Reddit, MediaWiki
  '.EasyMDEContainer, .editor-preview, .editor-preview-side, .toastui-editor-defaultUI, .w-md-editor, .bytemd, .vditor',
  '.tox-tinymce, .ck-editor, .cke, .block-editor'
].join(', ');
/** What somebody is typing, wherever it stands. */
export const TYPED = `${FIELD}, ${EDITOR}`;
/** Fields for more than one line. A search is none, however large it is, and nobody writes in those that only a script uses. */
export const LONG_FIELD = ':is(textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]:not(input), .CodeMirror, .cm-editor, .ace_editor, .monaco-editor):not([role="searchbox"], [role="combobox"], [role="search"] *, [name="q"], [readonly], [aria-hidden="true"], [name$="captcha-response"])';

/**
 * @typedef {'editor'|'guess'|'draft'} Kind
 *   editor: a field, its form or its dialog, and what has taken its place. guess: what stands around a field as if it
 *   belonged to it. draft: what a page has drawn while somebody was writing. A post that comes in can open the last two
 */
/** @type {WeakMap<Node, Kind>} */
const kinds = new WeakMap();
let hasClosed = false;
/** The editors of the page; one of them may have no field any more. @type {Set<WeakRef<Node>>} */
const editors = new Set();
/** Milliseconds for which an answer about the page holds, if nothing is heard of a change. */
const ANSWERS_HOLD = 250;
/** What was found out about the page as it is now. A long page is read in many short turns, which would ask the same again. */
let known = { typed: /** @type {WeakMap<Element, boolean>} */ (new WeakMap()), fields: /** @type {Element[]|null} */ (null), until: 0 };

/** Forgets the answers: the page has changed. */
export function forgetAnswers() {
  known = { typed: new WeakMap(), fields: null, until: performance.now() + ANSWERS_HOLD };
}

function knownNow() {
  if (performance.now() > known.until) forgetAnswers();
  return known;
}

/** @param {Node} part @param {Kind} kind */
export function close(part, kind) {
  const before = kinds.get(part);
  if (before && kind !== 'editor') return;
  if (before !== 'editor' && kind === 'editor') editors.add(new WeakRef(part));
  kinds.set(part, kind);
  hasClosed = true;
  forgetAnswers();
}

/** A post that comes in shows that a guess has reached too far: what holds the post is open again, the rest is not. @param {Node} post */
export function openAround(post) {
  forgetAnswers();
  for (let around = /** @type {Node|null} */ (post); around; around = around.parentNode) {
    const kind = kinds.get(around);
    if (!kind || kind === 'editor') continue;
    kinds.delete(around);
    if (around !== post) for (const part of around.childNodes) if (!part.contains(post)) close(part, kind);
  }
}

/** Why this very part of the page is closed, undefined if it is not. @param {Node} part */
export const kindOf = (part) => kinds.get(part);

/** Whether this very part of the page is closed. @param {Node} part */
export const isClosed = (part) => hasClosed && kinds.has(part);

/** Whether a part of the page is closed, or stands in something that is. @param {Node} part */
export function isInClosed(part) {
  let around = hasClosed ? /** @type {Node|null} */ (part) : null;
  while (around && !kinds.has(around)) around = around.parentNode;
  return around !== null;
}

/**
 * Whether an element is, or stands in, what somebody is typing or a copy of it. Parts of a post stand in the same boxes,
 * and there are many ways to make a field, so each box is asked once.
 * @param {Element} element
 * @returns {boolean}
 */
export function isTyped(element) {
  const { typed } = knownNow();
  const before = typed.get(element);
  if (before !== undefined) return before;
  const answer = (element.parentElement !== null && isTyped(element.parentElement)) || isClosed(element) || isInSlotOfField(element) || element.matches(TYPED) || isEditable(getComputedStyle(element));
  typed.set(element, answer);
  return answer;
}

/**
 * Whether a part of the page was given to a component that shows it in a field of its own. The style of the part says so
 * at first, and forgets it later.
 * @param {Element|Text} part
 */
export function isInSlotOfField(part) {
  let slot = part.assignedSlot;
  if (!slot && part.parentElement?.localName.includes('-')) {
    // Only an extension can look into a component that is closed.
    const inside = globalThis.chrome?.dom?.openOrClosedShadowRoot(part.parentElement);
    slot = Array.from(inside?.querySelectorAll('slot') ?? []).find((one) => one.assignedNodes().includes(part)) ?? null;
  }
  return Boolean(slot && isTyped(slot));
}

/** Whether somebody can write in an element, however the page has arranged that. isContentEditable knows only one of the ways. @param {CSSStyleDeclaration} style */
export function isEditable(style) {
  const modify = style.getPropertyValue('-webkit-user-modify');
  return modify !== '' && modify !== 'read-only';
}

/** The fields for more than one line that a person can see. */
export function fieldsInSight() {
  const now = knownNow();
  now.fields ??= Array.from(document.querySelectorAll(LONG_FIELD)).filter((field) => field.checkVisibility());
  return now.fields;
}

/** Whether there is an editor on the page, if only one whose field has gone. */
export function hasEditor() {
  for (const editor of editors) {
    const box = editor.deref();
    if (box?.isConnected) return true;
    if (!box) editors.delete(editor);
  }
  return document.querySelector(LONG_FIELD) !== null;
}

/** The text of a part as it stands in the page, seen or not, without what is typed there. @param {Element} part */
export function plainTextOf(part) {
  if (!hasClosed && !part.querySelector(TYPED)) return part.textContent;
  const isLeftOut = (/** @type {Node} */ node) => isClosed(node) || (node instanceof Element && node.matches(TYPED));
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => (isLeftOut(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  let text = '';
  while (walker.nextNode()) if (walker.currentNode instanceof Text) text += walker.currentNode.data;
  return text;
}

/** @param {Element} part @param {string} selector */
export function holds(part, selector) {
  return part.matches(selector) || part.querySelector(selector) !== null;
}
