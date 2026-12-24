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
import { MODEL } from './model.js';
import { createTokenizer } from './tokenizer.js';
import { DIMENSIONS, VECTOR_SCALE } from './vectors.js';

const PAGE = 65536;
/** The model starts at the second memory page: address 0 stays unused. */
const MODEL_AT = PAGE;
/** Header words that hold file offsets, and the words of one layer (lib/engine/encoder.ts). */
const OFFSET_WORDS = Object.freeze([4, 5, 6, 7, 8, 9, 10, 12]);
const LAYER_TABLE_WORD = 10;
const SCRATCH_WORD = 11;
const LAYER_WORDS = 28;

/**
 * The model reads English. From this share of whole known words on, a text counts as familiar: in the development
 * set 97 of 100 English posts, 15 of 100 French ones and no German, Spanish, Portuguese or Bengali one.
 */
const FAMILIAR_POST = 0.65;
/** A prompt is short and often names things, so only one that is foreign from end to end counts as unfamiliar. */
const FAMILIAR_PROMPT = 0.25;
const SHORT_PROMPT = 3;

/** @param {number} bytes */
const aligned = (bytes) => (bytes + 15) & ~15;

/**
 * @typedef {object} Reading   what the model makes of a text
 * @property {Int8Array} vector   all zeros (like nothing) when the text has no words
 * @property {boolean} familiar   it knows the language well enough for its judgement to count as sure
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
  const [encoder, file] = await Promise.all([open('lib/engine/encoder.wasm').then((response) => response.arrayBuffer()), open(MODEL.file)]);
  const memory = new WebAssembly.Memory({ initial: 1 });
  const { instance } = await WebAssembly.instantiate(encoder, { env: { memory } });
  const { encode, scratchBytes } = /** @type {any} */ (instance.exports);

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

  return {
    readPost(text) {
      const tokens = tokenize(text, MODEL.maximumTokens);
      if (!tokens.words) return { vector: new Int8Array(DIMENSIONS), familiar: false };
      return { vector: embed(tokens.ids), familiar: tokens.known / tokens.words >= FAMILIAR_POST };
    },
    readPrompt(text) {
      const tokens = tokenize(text, MODEL.maximumTokens);
      return {
        vector: embed(tokenize(MODEL.promptPrefix + text, MODEL.maximumTokens).ids),
        familiar: tokens.words < SHORT_PROMPT || tokens.known / tokens.words >= FAMILIAR_PROMPT
      };
    }
  };
}

/**
 * Streams a file into memory without a second copy of it.
 * @param {Uint8Array} target
 * @param {Response} file
 */
async function copyInto(target, file) {
  if (!file.ok || !file.body) throw new Error('the model file could not be opened');
  let at = 0;
  const reader = file.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > target.length) throw new Error('the model file is longer than recorded');
    target.set(value, at);
    at += value.length;
  }
  if (at !== target.length) throw new Error(`the model file is incomplete: ${at} of ${target.length} bytes`);
}
