/**
 * WordPiece for an uncased BERT vocabulary: text in, token ids out, the same ids as the model's own tokenizer
 * (test/fixtures/reference/tokens.json holds reference ids).
 *
 * Text is lower-cased, accents are removed, words split at spaces, punctuation and Chinese characters, and each
 * word becomes the longest pieces the vocabulary knows. A word with an unknown piece is one [UNK].
 *
 * It also says how much of a text the vocabulary knows as whole words. That tells English, which the model reads
 * well, from other languages, which it takes apart into fragments.
 */

/**
 * @typedef {object} Tokens
 * @property {number[]} ids      token ids including [CLS] and [SEP]
 * @property {number} words      words with a letter in them
 * @property {number} known      how many of those are written in Latin letters and one piece of the vocabulary
 * @property {boolean} knowsLongWord   one of the known has LONG_WORD letters. Short ones it has of many languages
 */

/** Spaces of every kind, and the only three control characters that count as one. */
const SPACE = /[\t\n\r\p{Z}]/u;
const PUNCTUATION = /[\p{P}$+<=>^`|~]/u;
const CHINESE = /[\u4E00-\u9FFF\u3400-\u4DBF\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B920}-\u{2CEAF}\uF900-\uFAFF\u{2F800}-\u{2FA1F}]/u;
/** Control and format characters, private-use ones, half characters and the replacement character. */
const DROPPED = /[\uFFFD\p{Cc}\p{Cf}\p{Co}\p{Cs}]/u;
const ACCENTS = /\p{Mn}/gu;
const LETTER = /\p{L}/u;
const LATIN = /[a-z]/;
const LONGEST_WORD = 100;
const LONG_WORD = 5;

/**
 * Lower-cases one character at a time, as the model's tokenizer does: for a whole word the capital sigma that ends
 * it would become another letter.
 * @param {string} text   without accents
 * @returns {string[]}
 */
function splitWords(text) {
  const words = [];
  let word = '';
  const finish = () => {
    if (word) words.push(word);
    word = '';
  };
  for (const character of text) {
    if (SPACE.test(character)) finish();
    else if (DROPPED.test(character)) continue;
    else if (CHINESE.test(character) || PUNCTUATION.test(character)) {
      finish();
      words.push(character);
    } else word += character.toLowerCase();
  }
  finish();
  return words;
}

/**
 * @param {string} vocabulary   one word piece per line; the line number is the token id
 * @returns {(text: string, limit: number) => Tokens} at most `limit` tokens
 */
export function createTokenizer(vocabulary) {
  /** @type {Map<string, number>} */
  const ids = new Map();
  let line = 0;
  for (const piece of vocabulary.split('\n')) ids.set(piece, line++);
  const [unknown, start, end] = ['[UNK]', '[CLS]', '[SEP]'].map((name) => {
    const id = ids.get(name);
    if (id === undefined) throw new Error('not a WordPiece vocabulary');
    return id;
  });

  /** @param {string} word @returns {number[]} */
  function piecesOf(word) {
    const characters = Array.from(word);
    if (characters.length > LONGEST_WORD) return [unknown];
    const pieces = [];
    for (let from = 0; from < characters.length;) {
      let to = characters.length;
      let id;
      for (; to > from; to--) {
        id = ids.get((from ? '##' : '') + characters.slice(from, to).join(''));
        if (id !== undefined) break;
      }
      if (id === undefined) return [unknown];
      pieces.push(id);
      from = to;
    }
    return pieces;
  }

  return function tokenize(text, limit) {
    const tokens = [start];
    let words = 0;
    let known = 0;
    let knowsLongWord = false;
    for (const word of splitWords(text.normalize('NFD').replace(ACCENTS, ''))) {
      const pieces = piecesOf(word);
      for (const piece of pieces) tokens.push(piece);
      if (LETTER.test(word)) {
        words++;
        if (pieces.length === 1 && pieces[0] !== unknown && LATIN.test(word)) {
          known++;
          knowsLongWord ||= word.length >= LONG_WORD;
        }
      }
      if (tokens.length >= limit) break;
    }
    if (tokens.length > limit - 1) tokens.length = limit - 1;
    tokens.push(end);
    return { ids: tokens, words, known, knowsLongWord };
  };
}
