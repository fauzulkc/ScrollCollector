/** Takes the words of a post out of a page the way a person reads them there. */

/** What somebody is typing. It is never read, not even to compare it. */
const TYPED = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]';
/** Parts of a post that are not words of its author. */
const NOT_TEXT = `${TYPED}, form, button, [role="button"], [role="toolbar"], [role="menu"], [role="dialog"], script, style, noscript, template, svg, canvas, iframe, video, audio, object, [hidden]`;
const BLOCKS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
/** Sites show emoji as small pictures; the character is their alternative text. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3|\p{Emoji_Modifier}|\u200D|\uFE0F)+$/u;
const INVISIBLE = /[\u200B\u2060\uFEFF\u00AD]/g;

/**
 * @param {Element|null|undefined} root
 * @param {{ without?: string }} [options]   selector of parts that belong to somebody else: a quoted post, comments
 * @returns {string} the lines a person sees, '' when there is nothing to read
 */
export function textOf(root, { without = '' } = {}) {
  if (!root || root.closest(TYPED)) return '';
  const skipped = without ? `${NOT_TEXT}, ${without}` : NOT_TEXT;
  const keepsLines = getComputedStyle(root).whiteSpace.startsWith('pre');
  let text = '';
  /** @param {Node} node */
  const read = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const words = /** @type {Text} */ (child).data;
        text += keepsLines ? words : words.replace(/\s+/g, ' ');
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const element = /** @type {Element} */ (child);
        if (element.matches(skipped)) continue;
        if (element.tagName === 'IMG') {
          const alternative = element.getAttribute('alt') ?? '';
          if (EMOJI.test(alternative)) text += alternative;
          continue;
        }
        const isBlock = BLOCKS.has(element.tagName);
        if (isBlock) text += '\n';
        read(element);
        if (isBlock) text += '\n';
      }
    }
  };
  read(root);
  return text.replace(INVISIBLE, '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
