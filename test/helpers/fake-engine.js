/**
 * A model that understands a few words, for tests of everything around the model. A text is a mixture of the
 * subjects whose names it contains; "nearly <subject>" means something close to it, which gives a possible match.
 */
import { DIMENSIONS, VECTOR_SCALE } from '../../lib/engine/vectors.js';

const SUBJECTS = ['robots', 'gardens', 'music', 'trains', 'cooking'];
/** Similarities that are a clear match and a possible match (lib/matching/calibration.js). */
const CLOSE = 0.6;

/** @param {string} text */
function read(text) {
  const vector = new Int8Array(DIMENSIONS);
  const words = text.toLowerCase();
  const parts = new Float64Array(DIMENSIONS);
  SUBJECTS.forEach((subject, i) => {
    if (words.includes(`nearly ${subject}`)) {
      parts[i] = CLOSE;
      parts[SUBJECTS.length + i] = Math.sqrt(1 - CLOSE * CLOSE);
    } else if (words.includes(subject)) parts[i] = 1;
  });
  if (!parts.some(Boolean)) parts[DIMENSIONS - 1] = 1;
  // Spread every part over 30 numbers, so that none is cut off at 127.
  const length = Math.hypot(...parts);
  parts.forEach((part, i) => {
    if (part) for (let k = 0; k < 30; k++) vector[(i * 37 + k * 11) % DIMENSIONS] += Math.round(((part / length) * VECTOR_SCALE) / Math.sqrt(30));
  });
  return { vector, familiar: !words.includes('foreign') };
}

export function createFakeEngine() {
  const engine = { reads: /** @type {string[]} */ ([]), fails: false };
  return Object.assign(engine, {
    load: async () => {
      if (engine.fails) throw new Error('no model');
      const readText = (text) => {
        engine.reads.push(text);
        return read(text);
      };
      return { readPost: readText, readPrompt: readText };
    }
  });
}
