/**
 * Vectors as the collection stores them: DIMENSIONS signed bytes at one common scale. Shared by the service
 * worker (which makes them), the panel (which compares them) and the evaluation.
 */
import { startEncoder } from './files.js';

export const DIMENSIONS = 384;

/**
 * One unit of a stored number is 1 / VECTOR_SCALE of a length-one vector. The packed model rotates its output so
 * that no number of a vector stands out: 0.25 is five times the usual size, so nothing is cut off in practice.
 */
export const VECTOR_SCALE = 508;

/** Turns a dot product of two stored vectors into the cosine similarity of the two texts. */
export const SIMILARITY_UNIT = 1 / (VECTOR_SCALE * VECTOR_SCALE);

const PAGE = 65536;
const VECTOR_AT = 1024;
const TABLE_AT = PAGE;

/** What can be compared with a prompt: a whole table, or a part of it. @typedef {Pick<VectorTable, 'length'|'products'>} Rows */

/**
 * A growing table of post vectors in WebAssembly memory, compared with one prompt at a time. Ten thousand posts
 * take about 4 MB and well under a millisecond per prompt.
 */
export class VectorTable {
  /** @param {(path: string) => Promise<Response>} open   reads a packaged file by its path */
  static async create(open) {
    const memory = new WebAssembly.Memory({ initial: 2 });
    const { compare } = await startEncoder(open, memory);
    return new VectorTable(memory, compare);
  }

  /**
   * @param {WebAssembly.Memory} memory
   * @param {(vector: number, stored: number, rows: number, size: number, result: number) => void} compare
   */
  constructor(memory, compare) {
    this.memory = memory;
    this.compare = compare;
    this.length = 0;
  }

  /** @param {number} rows   makes room for this many posts, plus their results */
  reserve(rows) {
    const needed = TABLE_AT + rows * (DIMENSIONS + 4) + 16;
    const missing = needed - this.memory.buffer.byteLength;
    if (missing > 0) this.memory.grow(Math.ceil(Math.max(missing, this.memory.buffer.byteLength / 4) / PAGE));
  }

  /**
   * Stores vectors from position `index` on.
   * @param {number} index
   * @param {Int8Array} vectors   one or more vectors, end to end
   */
  set(index, vectors) {
    this.length = Math.max(this.length, index + vectors.length / DIMENSIONS);
    this.reserve(this.length);
    new Int8Array(this.memory.buffer).set(vectors, TABLE_AT + index * DIMENSIONS);
  }

  /** Forgets the vector at a position: it is like nothing from then on. @param {number} index */
  clear(index) {
    this.set(index, new Int8Array(DIMENSIONS));
  }

  /** Takes a vector out; the last one moves to its position. @param {number} index */
  remove(index) {
    this.length--;
    const last = TABLE_AT + this.length * DIMENSIONS;
    new Int8Array(this.memory.buffer).copyWithin(TABLE_AT + index * DIMENSIONS, last, last + DIMENSIONS);
  }

  /**
   * @param {Int8Array} vector
   * @returns {Int32Array} its dot product with every stored vector, by position; valid until the next call
   */
  products(vector) {
    const rows = this.length;
    this.reserve(rows);
    new Int8Array(this.memory.buffer).set(vector, VECTOR_AT);
    const resultAt = (TABLE_AT + rows * DIMENSIONS + 15) & ~15;
    this.compare(VECTOR_AT, TABLE_AT, rows, DIMENSIONS, resultAt);
    return new Int32Array(this.memory.buffer, resultAt, rows);
  }

  /**
   * A few posts among thousands, to compare only these.
   * @param {number[]} positions   none twice
   * @returns {Rows} their vectors in this order, as they are when they are compared
   */
  part(positions) {
    return {
      length: positions.length,
      products: (vector) => {
        this.reserve(this.length);
        new Int8Array(this.memory.buffer).set(vector, VECTOR_AT);
        const resultAt = (TABLE_AT + this.length * DIMENSIONS + 15) & ~15;
        positions.forEach((position, i) => this.compare(VECTOR_AT, TABLE_AT + position * DIMENSIONS, 1, DIMENSIONS, resultAt + 4 * i));
        return new Int32Array(this.memory.buffer, resultAt, positions.length);
      }
    };
  }

  /**
   * Only the evaluation asks for these (eval/matching/sets.mjs).
   * @param {Int8Array} vector   of a prompt
   * @returns {Float32Array} its cosine similarity with every stored post, by position
   */
  similarities(vector) {
    const products = this.products(vector);
    const similarities = new Float32Array(products.length);
    for (let i = 0; i < products.length; i++) similarities[i] = products[i] * SIMILARITY_UNIT;
    return similarities;
  }
}

/** The cosine similarity of two stored vectors (for a handful; use VectorTable for a collection). @param {Int8Array} a @param {Int8Array} b */
export function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < DIMENSIONS; i++) sum += a[i] * b[i];
  return sum * SIMILARITY_UNIT;
}
