/**
 * What a prompt is about, without the words and signs that only ask for it: "Find me posts about night trains." is
 * read as "night trains". They hardly change which posts come first, but they make all posts look more alike to the
 * prompt than the match lines expect: on the development set the same wishes had 187 wrong matches as "X", 379 as
 * "posts about X", 365 with an emoji on each side and 248 as "#X". People see their own words everywhere: only what the
 * model reads is changed. Pure.
 */

/** Emojis with what belongs to them, the bullets of copied lists, and quotation marks. */
const SIGNS = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u20E3•◦▪‣·●►→"“”„«»]/gu;
/** The end of a sentence or a line. A full stop behind a short word belongs to it: "Dr. Who", "U.S. politics". */
const BETWEEN_SENTENCES = /(?<=\p{L}{4}\.|[!?;])\s+|\s*\n\s*/u;
const LIST_MARK = /^(?:[-–—*#>]+|\d{1,2}[.)])\s+/;
const END = /(?:[\s.,;:!?。।]|(?<=[\s,])(?:etc|and so on)\b)+$/iu;

const HOW_MANY = '(?:(?:all|any|some|more|the|latest|new)\\s+)*';
const POSTS_ABOUT = '(?:posts?|articles?|content|updates|stories|things|anything|everything)\\s+(?:about|on|regarding|concerning|related\\s+to|relating\\s+to)\\s+';
/** A verb needs its "me", because "show jumping" and "get rich slowly" are subjects. */
const I_WANT = [
  '(?:(?:can|could|would)\\s+you\\s+)?(?:please\\s+)?(?:(?:find|show|give|get|send|bring)\\s+me|collect)',
  'i\\s*(?:[\'’]?m|\\s+am)\\s+(?:(?:really|very|always)\\s+)?(?:interested\\s+in|looking\\s+for|curious\\s+about|fascinated\\s+by|passionate\\s+about)',
  'i(?:\\s+want|\\s+would\\s+like|[\'’]?d\\s+like)(?:\\s+to\\s+(?:see|read|find))?',
  'i\\s+(?:(?:really|also)\\s+)?(?:like|love|enjoy)(?:\\s+(?:seeing|reading))?'
].join('|');
const REQUEST = new RegExp(`^(?:please\\s+)?(?:(?:${I_WANT})\\s+${HOW_MANY}(?:${POSTS_ABOUT})?|(?:(?:find|show|collect|get|give)\\s+)?${HOW_MANY}${POSTS_ABOUT})`, 'i');
const POSTS = /\s+posts$/i;
/**
 * The sign of a hashtag, not that of "C#" or "#1". The words behind it stay as they are: "#RemoteWork" would be read better
 * as two words, but "#JavaScript" and "#LinkedIn" far worse, and nothing tells which is which.
 */
const HASH = /(?<![\p{L}\p{N}])#(?=\p{L})/gu;

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * @param {string} prompt
 * @returns {string} in plain letters, the sentences joined by commas; the prompt itself when nothing would be left
 */
export function subjectOf(prompt) {
  const sentences = prompt.normalize('NFKC').replace(SIGNS, ' ').replace(HASH, '').split(BETWEEN_SENTENCES);
  const subjects = sentences.map((sentence) => sentence.trim().replace(LIST_MARK, '').replace(END, '').replace(REQUEST, '').replace(POSTS, ''));
  return subjects.filter((subject) => LETTER_OR_DIGIT.test(subject)).join(', ').replace(/\s+/g, ' ') || prompt;
}
