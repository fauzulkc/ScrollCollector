/**
 * Turns texts into vectors, on the device, inside the calling context (the service worker).
 *
 * The packed model (scripts/pack-model.mjs) is streamed into WebAssembly memory, so it exists there once and
 * nowhere else. There is nothing to unload: when Chrome stops the service worker the memory is gone, and
 * loading again takes a fraction of a second.
 *
 * A vector is DIMENSIONS signed bytes at one common scale, so the similarity of two texts is their dot product
 * divided by a constant (lib/engine/vectors.js).
 */
import { openFile, startEncoder } from './files.js';
import { MODEL } from './model.js';
import { ENGLISH_WORD, FOREIGN_WORD } from './small-words.js';
import { subjectOf } from './subject.js';
import { createTokenizer } from './tokenizer.js';
import { DIMENSIONS, VECTOR_SCALE } from './vectors.js';

/**
 * Names the way this version reads a text. What was stored under another name is read again, so whoever changes what a
 * text becomes (in this file, subject.js, tokenizer.js or encoder.ts) raises the number.
 */
export const READING = `${MODEL.sha256} 2`;

const PAGE = 65536;
/** The model starts at the second memory page: address 0 stays unused. */
const MODEL_AT = PAGE;
/** Header words that hold file offsets, and the words of one layer (lib/engine/encoder.ts). */
const OFFSET_WORDS = Object.freeze([4, 5, 6, 7, 8, 9, 10, 12]);
const LAYER_TABLE_WORD = 10;
const SCRATCH_WORD = 11;
const LAYER_WORDS = 28;

/**
 * The model reads English. A post counts as familiar when the vocabulary knows most of its words as a whole, or half of
 * them when one is common in English only. A title is short and full of names, so there some are enough, as long as no
 * letter and no small word belongs to another language. In the development set that is true of 1,111 of 1,114 English
 * posts, 12 of 81 French ones, and of no German, Spanish, Portuguese or Bengali one; and of 264 of 267 titles that stood
 * on Hacker News, GitHub and YouTube in December 2026.
 */
const MOST_WORDS = 0.65;
const HALF_THE_WORDS = 0.5;
const SOME_WORDS = 0.4;
/** A title has fewer words than this. */
const LONGER_THAN_A_TITLE = 12;
const FOREIGN_LETTER = /[^\p{ASCII}\p{Extended_Pictographic}\p{P}\p{S}\uFE0F\u200D]/u;

/**
 * Letters and digits in the fancy fonts that posts use for emphasis. The vocabulary has only the plain ones: read as
 * they are, a bold headline would mean nothing.
 */
const FANCY = /[[\p{L}\p{N}]&&[\u2100-\u214F\uFF00-\uFF5E\u{1D400}-\u{1D7FF}]]+/gv;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** @param {string} text */
const inPlainLetters = (text) => text.replace(FANCY, (letters) => letters.normalize('NFKC'));

/** @param {string} text   in plain letters @param {number} words @param {number} known   of the words */
function isInEnglish(text, words, known) {
  const share = known / words;
  return share >= MOST_WORDS || (share >= HALF_THE_WORDS && ENGLISH_WORD.test(text)) || (share >= SOME_WORDS && words < LONGER_THAN_A_TITLE && !FOREIGN_LETTER.test(text) && !FOREIGN_WORD.test(text));
}

/**
 * A prompt is short and often lists names, which no vocabulary knows, so its letters decide: of words in another
 * script the model sees nothing at all, and all of them look alike to it.
 * @param {string} text
 */
function isInLatinLetters(text) {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.filter((letter) => /\p{Script=Latin}/u.test(letter)).length * 2 >= letters.length;
}

/** @param {number} bytes */
const aligned = (bytes) => (bytes + 15) & ~15;

/**
 * @typedef {object} Reading   what the model makes of a text
 * @property {Int8Array} vector   all zeros (like nothing) when the text has no words
 * @property {boolean} familiar   it knows the language well enough for its judgement to count as sure
 * @property {boolean} [knowsLongWord]   of a prompt: one of its longer words is in the vocabulary. The editor's hints ask that
 */

/**
 * @typedef {object} Engine
 * @property {(text: string) => Reading} readPost     reads the first MODEL.maximumTokens tokens
 * @property {(text: string) => Reading} readPrompt
 */

/**
 * @param {(path: string) => Promise<Response>} open   reads a packaged file by its path from the extension's root
 * @returns {Promise<Engine>}
 */
export async function loadEngine(open) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const [{ encode, scratchBytes }, file] = await Promise.all([startEncoder(open, memory), openFile(open, MODEL.file)]);

  const idsAt = aligned(MODEL_AT + MODEL.bytes);
  const scratchAt = aligned(idsAt + MODEL.maximumTokens * 4);
  const needed = scratchAt + scratchBytes(MODEL.maximumTokens, MODEL.dimensions, MODEL.innerSize);
  memory.grow(Math.ceil(needed / PAGE) - 1);
  await copyInto(new Uint8Array(memory.buffer, MODEL_AT, MODEL.bytes), file);

  const words = new Uint32Array(memory.buffer);
  const header = MODEL_AT / 4;
  for (const word of OFFSET_WORDS) if (words[header + word]) words[header + word] += MODEL_AT;
  words[header + SCRATCH_WORD] = scratchAt;
  const table = words[header + LAYER_TABLE_WORD] / 4;
  for (let i = 0; i < MODEL.layers * LAYER_WORDS; i++) words[table + i] += MODEL_AT;

  const vocabulary = new TextDecoder().decode(new Uint8Array(memory.buffer, MODEL_AT + MODEL.vocabularyAt, MODEL.vocabularyBytes));
  const tokenize = createTokenizer(vocabulary);

  /** @param {number[]} ids */
  function embed(ids) {
    words.set(ids, idsAt / 4);
    const values = new Float32Array(memory.buffer, encode(MODEL_AT, idsAt, ids.length), DIMENSIONS);
    const vector = new Int8Array(DIMENSIONS);
    for (let i = 0; i < DIMENSIONS; i++) vector[i] = Math.max(-127, Math.min(127, Math.round(values[i] * VECTOR_SCALE)));
    return vector;
  }

  const nothing = () => ({ vector: new Int8Array(DIMENSIONS), familiar: false });

  return {
    readPost(text) {
      const plain = inPlainLetters(text);
      const { ids, words, known } = tokenize(plain, MODEL.maximumTokens);
      if (!words) return nothing();
      return { vector: embed(ids), familiar: isInEnglish(plain, words, known) };
    },
    readPrompt(text) {
      // Without a word only the prefix would be read, and that is a little like every post.
      if (!LETTER_OR_DIGIT.test(text)) return nothing();
      const subject = subjectOf(text);
      const { ids } = tokenize(MODEL.promptPrefix + subject, MODEL.maximumTokens);
      return { vector: embed(ids), familiar: isInLatinLetters(subject), knowsLongWord: tokenize(subject, MODEL.maximumTokens).knowsLongWord };
    }
  };
}

/**
 * Streams a file into memory without a second copy of it.
 * @param {Uint8Array} target
 * @param {Response} file
 */
async function copyInto(target, file) {
  let at = 0;
  const reader = /** @type {ReadableStream<Uint8Array>} */ (file.body).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > target.length) throw new Error('the model file is longer than recorded');
    target.set(value, at);
    at += value.length;
  }
  if (at !== target.length) throw new Error(`the model file is incomplete: ${at} of ${target.length} bytes`);
}
