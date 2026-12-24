/**
 * The sentence encoder: a BERT network in WebAssembly SIMD, compiled by AssemblyScript to encoder.wasm.
 *
 * Weights are 8-bit, one scale per output row. Activations are quantised to 7 bits, once per token, right
 * before each matrix. With |weight| <= 127 and activation <= 127 no intermediate can saturate, so the relaxed
 * dot product gives the same integers on every processor and a text always gets the same vector.
 *
 * One text per call, one thread, no allocation: the caller owns the memory (lib/engine/engine.js).
 * Every address in the header and in the layer table is a byte offset into that memory.
 */

// Header words of a packed model (scripts/pack-model.mjs writes them, lib/engine/engine.js relocates them).
const HIDDEN_SIZE = 0, LAYER_COUNT = 1, HEAD_COUNT = 2, INNER_SIZE = 3;
const TOKEN_WEIGHTS = 4, TOKEN_SCALES = 5, POSITION_WEIGHTS = 6, SEGMENT_WEIGHTS = 7;
const INPUT_NORM_WEIGHT = 8, INPUT_NORM_BIAS = 9, LAYER_TABLE = 10, SCRATCH = 11, PROJECTION = 12;

// One layer in the table: six matrices of {weights, scales, rowSums, bias}, then two norms of {weight, bias}.
const MATRIX_BYTES: usize = 16;
const LAYER_BYTES: usize = 28 * 4;
const NORM_EPSILON: f32 = 1e-12;

// @ts-ignore: decorator
@inline function word(table: usize, index: i32): usize { return load<u32>(table + (<usize>index << 2)); }

// @ts-ignore: decorator
@inline function sumOfLanes(value: v128): f32 {
  return f32x4.extract_lane(value, 0) + f32x4.extract_lane(value, 1) + f32x4.extract_lane(value, 2) + f32x4.extract_lane(value, 3);
}

/** [sum of a, sum of b, sum of c, sum of d] */
// @ts-ignore: decorator
@inline function sumOfEach(a: v128, b: v128, c: v128, d: v128): v128 {
  const ab = i32x4.add(i32x4.shuffle(a, b, 0, 4, 2, 6), i32x4.shuffle(a, b, 1, 5, 3, 7));
  const cd = i32x4.add(i32x4.shuffle(c, d, 0, 4, 2, 6), i32x4.shuffle(c, d, 1, 5, 3, 7));
  return i32x4.add(i32x4.shuffle(ab, cd, 0, 1, 4, 5), i32x4.shuffle(ab, cd, 2, 3, 6, 7));
}

/**
 * Quantises every token's row of `size` numbers to 0..127 with its own lowest value and step.
 * `steps` receives `tokens` steps followed by `tokens` lowest values.
 */
function quantizeRows(source: usize, tokens: i32, size: i32, target: usize, steps: usize): void {
  const lowest = steps + (<usize>tokens << 2);
  for (let token = 0; token < tokens; token++) {
    let low4 = v128.load(source), high4 = low4;
    for (let i = 4; i < size; i += 4) {
      const values = v128.load(source + (<usize>i << 2));
      low4 = f32x4.pmin(low4, values);
      high4 = f32x4.pmax(high4, values);
    }
    const low = min(min(f32x4.extract_lane(low4, 0), f32x4.extract_lane(low4, 1)), min(f32x4.extract_lane(low4, 2), f32x4.extract_lane(low4, 3)));
    const high = max(max(f32x4.extract_lane(high4, 0), f32x4.extract_lane(high4, 1)), max(f32x4.extract_lane(high4, 2), f32x4.extract_lane(high4, 3)));
    let step = (high - low) / 127;
    if (!(step > 0)) step = 1;
    store<f32>(steps + (<usize>token << 2), step);
    store<f32>(lowest + (<usize>token << 2), low);
    const offset = f32x4.splat(low), inverse = f32x4.splat(<f32>1 / step), half = f32x4.splat(0.5);
    for (let i = 0; i < size; i += 16) {
      const at = source + (<usize>i << 2);
      const a = i32x4.trunc_sat_f32x4_s(f32x4.add(f32x4.mul(f32x4.sub(v128.load(at), offset), inverse), half));
      const b = i32x4.trunc_sat_f32x4_s(f32x4.add(f32x4.mul(f32x4.sub(v128.load(at, 16), offset), inverse), half));
      const c = i32x4.trunc_sat_f32x4_s(f32x4.add(f32x4.mul(f32x4.sub(v128.load(at, 32), offset), inverse), half));
      const d = i32x4.trunc_sat_f32x4_s(f32x4.add(f32x4.mul(f32x4.sub(v128.load(at, 48), offset), inverse), half));
      v128.store(target + i, i8x16.narrow_i16x8_u(i16x8.narrow_i32x4_s(a, b), i16x8.narrow_i32x4_s(c, d)));
    }
    source += <usize>size << 2;
    target += size;
  }
}

/**
 * result[token][output] = (sum of weights[output] * quantised[token] * step + lowest * rowSum[output]) * scale[output] + bias[output]
 * Four tokens and two outputs at a time, so a row of weights is read once for four tokens.
 */
function multiply(quantised: usize, steps: usize, tokens: i32, inputs: i32, matrix: usize, outputs: i32, result: usize): void {
  const weights = word(matrix, 0), scales = word(matrix, 1), rowSums = word(matrix, 2), bias = word(matrix, 3);
  const lowest = steps + (<usize>tokens << 2), resultRow = <usize>outputs << 2;
  let token = 0;
  for (; token + 4 <= tokens; token += 4) {
    const token0 = quantised + <usize>(token * inputs), token1 = token0 + inputs, token2 = token1 + inputs, token3 = token2 + inputs;
    const step4 = v128.load(steps + (<usize>token << 2)), lowest4 = v128.load(lowest + (<usize>token << 2));
    for (let output = 0; output < outputs; output += 2) {
      const weightsA = weights + <usize>(output * inputs), weightsB = weightsA + inputs;
      let a0 = i32x4.splat(0), a1 = a0, a2 = a0, a3 = a0, b0 = a0, b1 = a0, b2 = a0, b3 = a0;
      for (let i = 0; i < inputs; i += 16) {
        const rowA = v128.load(weightsA + i), rowB = v128.load(weightsB + i);
        const input0 = v128.load(token0 + i), input1 = v128.load(token1 + i), input2 = v128.load(token2 + i), input3 = v128.load(token3 + i);
        a0 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowA, input0, a0); b0 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowB, input0, b0);
        a1 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowA, input1, a1); b1 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowB, input1, b1);
        a2 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowA, input2, a2); b2 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowB, input2, b2);
        a3 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowA, input3, a3); b3 = i32x4.relaxed_dot_i8x16_i7x16_add_s(rowB, input3, b3);
      }
      const at = <usize>output << 2;
      const resultA = f32x4.add(f32x4.mul(f32x4.add(f32x4.mul(f32x4.convert_i32x4_s(sumOfEach(a0, a1, a2, a3)), step4),
        f32x4.mul(lowest4, v128.load32_splat(rowSums + at))), v128.load32_splat(scales + at)), v128.load32_splat(bias + at));
      const resultB = f32x4.add(f32x4.mul(f32x4.add(f32x4.mul(f32x4.convert_i32x4_s(sumOfEach(b0, b1, b2, b3)), step4),
        f32x4.mul(lowest4, v128.load32_splat(rowSums + at, 4))), v128.load32_splat(scales + at, 4)), v128.load32_splat(bias + at, 4));
      const row0 = result + (<usize>(token * outputs + output) << 2), row1 = row0 + resultRow, row2 = row1 + resultRow, row3 = row2 + resultRow;
      store<f32>(row0, f32x4.extract_lane(resultA, 0)); store<f32>(row0, f32x4.extract_lane(resultB, 0), 4);
      store<f32>(row1, f32x4.extract_lane(resultA, 1)); store<f32>(row1, f32x4.extract_lane(resultB, 1), 4);
      store<f32>(row2, f32x4.extract_lane(resultA, 2)); store<f32>(row2, f32x4.extract_lane(resultB, 2), 4);
      store<f32>(row3, f32x4.extract_lane(resultA, 3)); store<f32>(row3, f32x4.extract_lane(resultB, 3), 4);
    }
  }
  for (; token < tokens; token++) {
    const input = quantised + <usize>(token * inputs);
    const step = v128.load32_splat(steps + (<usize>token << 2)), low = v128.load32_splat(lowest + (<usize>token << 2));
    for (let output = 0; output < outputs; output += 4) {
      const weights0 = weights + <usize>(output * inputs), weights1 = weights0 + inputs, weights2 = weights1 + inputs, weights3 = weights2 + inputs;
      let sum0 = i32x4.splat(0), sum1 = sum0, sum2 = sum0, sum3 = sum0;
      for (let i = 0; i < inputs; i += 16) {
        const values = v128.load(input + i);
        sum0 = i32x4.relaxed_dot_i8x16_i7x16_add_s(v128.load(weights0 + i), values, sum0);
        sum1 = i32x4.relaxed_dot_i8x16_i7x16_add_s(v128.load(weights1 + i), values, sum1);
        sum2 = i32x4.relaxed_dot_i8x16_i7x16_add_s(v128.load(weights2 + i), values, sum2);
        sum3 = i32x4.relaxed_dot_i8x16_i7x16_add_s(v128.load(weights3 + i), values, sum3);
      }
      const at = <usize>output << 2;
      v128.store(result + (<usize>(token * outputs + output) << 2), f32x4.add(f32x4.mul(f32x4.add(
        f32x4.mul(f32x4.convert_i32x4_s(sumOfEach(sum0, sum1, sum2, sum3)), step),
        f32x4.mul(low, v128.load(rowSums + at))), v128.load(scales + at)), v128.load(bias + at)));
    }
  }
}

/** values = norm(values + residual), for every token. Pass residual = 0 for a plain norm. */
function addAndNormalize(values: usize, residual: usize, tokens: i32, size: i32, weight: usize, bias: usize): void {
  for (let token = 0; token < tokens; token++) {
    let sum = f32x4.splat(0);
    for (let i = 0; i < size; i += 4) {
      const at = <usize>i << 2;
      const value = residual ? f32x4.add(v128.load(values + at), v128.load(residual + at)) : v128.load(values + at);
      v128.store(values + at, value);
      sum = f32x4.add(sum, value);
    }
    const mean = f32x4.splat(sumOfLanes(sum) / <f32>size);
    let squares = f32x4.splat(0);
    for (let i = 0; i < size; i += 4) {
      const difference = f32x4.sub(v128.load(values + (<usize>i << 2)), mean);
      squares = f32x4.add(squares, f32x4.mul(difference, difference));
    }
    const inverse = f32x4.splat(<f32>1 / sqrt<f32>(sumOfLanes(squares) / <f32>size + NORM_EPSILON));
    for (let i = 0; i < size; i += 4) {
      const at = <usize>i << 2;
      v128.store(values + at, f32x4.add(f32x4.mul(f32x4.mul(f32x4.sub(v128.load(values + at), mean), inverse), v128.load(weight + at)), v128.load(bias + at)));
    }
    values += <usize>size << 2;
    if (residual) residual += <usize>size << 2;
  }
}

/** e to the power of each lane, for values up to 88 (the Cephes polynomial). */
// @ts-ignore: decorator
@inline function exponential(value: v128): v128 {
  value = f32x4.pmax(value, f32x4.splat(-87.3));
  const power = f32x4.nearest(f32x4.mul(value, f32x4.splat(1.44269504)));
  const rest = f32x4.sub(f32x4.sub(value, f32x4.mul(power, f32x4.splat(0.693359375))), f32x4.mul(power, f32x4.splat(-2.12194440e-4)));
  let sum = f32x4.splat(1.9875691500e-4);
  sum = f32x4.add(f32x4.mul(sum, rest), f32x4.splat(1.3981999507e-3));
  sum = f32x4.add(f32x4.mul(sum, rest), f32x4.splat(8.3334519073e-3));
  sum = f32x4.add(f32x4.mul(sum, rest), f32x4.splat(4.1665795894e-2));
  sum = f32x4.add(f32x4.mul(sum, rest), f32x4.splat(1.6666665459e-1));
  sum = f32x4.add(f32x4.mul(sum, rest), f32x4.splat(5.0000001201e-1));
  sum = f32x4.add(f32x4.add(f32x4.mul(f32x4.mul(sum, rest), rest), rest), f32x4.splat(1));
  return f32x4.mul(sum, i32x4.shl(i32x4.add(i32x4.trunc_sat_f32x4_s(power), i32x4.splat(127)), 23));
}

/** The exact GELU activation, x * Phi(x), in place (error function: Abramowitz and Stegun 7.1.26). */
function activate(values: usize, count: i32): void {
  const one = f32x4.splat(1), half = f32x4.splat(0.5), zero = f32x4.splat(0);
  for (let i = 0; i < count; i += 4) {
    const at = values + (<usize>i << 2), value = v128.load(at);
    const distance = f32x4.mul(f32x4.abs(value), f32x4.splat(0.70710678));
    const t = f32x4.div(one, f32x4.add(one, f32x4.mul(distance, f32x4.splat(0.3275911))));
    let series = f32x4.add(f32x4.mul(t, f32x4.splat(1.061405429)), f32x4.splat(-1.453152027));
    series = f32x4.add(f32x4.mul(series, t), f32x4.splat(1.421413741));
    series = f32x4.add(f32x4.mul(series, t), f32x4.splat(-0.284496736));
    series = f32x4.add(f32x4.mul(series, t), f32x4.splat(0.254829592));
    const tail = f32x4.mul(f32x4.mul(f32x4.mul(series, t), exponential(f32x4.neg(f32x4.mul(distance, distance)))), half);
    v128.store(at, f32x4.mul(value, v128.bitselect(tail, f32x4.sub(one, tail), f32x4.lt(value, zero))));
  }
}

/** Attention, one head at a time: result[token] = sum over others of softmax(query[token] . key[other] / sqrt(headSize)) * value[other]. */
function attend(queries: usize, keys: usize, valuesAt: usize, tokens: i32, hidden: i32, heads: i32, result: usize, scores: usize): void {
  const headSize = hidden / heads, rowBytes = <usize>hidden << 2;
  const inverseRoot = f32x4.splat(<f32>1 / sqrt<f32>(<f32>headSize));
  const padded = (tokens + 3) & ~3;
  for (let head = 0; head < heads; head++) {
    const headAt = <usize>(head * headSize) << 2;
    for (let token = 0; token < tokens; token++) {
      const query = queries + <usize>token * rowBytes + headAt;
      let other = 0;
      for (; other + 4 <= tokens; other += 4) {
        const key0 = keys + <usize>other * rowBytes + headAt, key1 = key0 + rowBytes, key2 = key1 + rowBytes, key3 = key2 + rowBytes;
        let sum0 = f32x4.splat(0), sum1 = sum0, sum2 = sum0, sum3 = sum0;
        for (let i = 0; i < headSize; i += 4) {
          const at = <usize>i << 2, part = v128.load(query + at);
          sum0 = f32x4.add(sum0, f32x4.mul(part, v128.load(key0 + at))); sum1 = f32x4.add(sum1, f32x4.mul(part, v128.load(key1 + at)));
          sum2 = f32x4.add(sum2, f32x4.mul(part, v128.load(key2 + at))); sum3 = f32x4.add(sum3, f32x4.mul(part, v128.load(key3 + at)));
        }
        const low = f32x4.add(f32x4.shuffle(sum0, sum1, 0, 4, 2, 6), f32x4.shuffle(sum0, sum1, 1, 5, 3, 7));
        const high = f32x4.add(f32x4.shuffle(sum2, sum3, 0, 4, 2, 6), f32x4.shuffle(sum2, sum3, 1, 5, 3, 7));
        v128.store(scores + (<usize>other << 2), f32x4.mul(f32x4.add(f32x4.shuffle(low, high, 0, 1, 4, 5), f32x4.shuffle(low, high, 2, 3, 6, 7)), inverseRoot));
      }
      for (; other < tokens; other++) {
        const key = keys + <usize>other * rowBytes + headAt;
        let sum = f32x4.splat(0);
        for (let i = 0; i < headSize; i += 4) sum = f32x4.add(sum, f32x4.mul(v128.load(query + (<usize>i << 2)), v128.load(key + (<usize>i << 2))));
        store<f32>(scores + (<usize>other << 2), sumOfLanes(sum) * f32x4.extract_lane(inverseRoot, 0));
      }
      for (; other < padded; other++) store<f32>(scores + (<usize>other << 2), -Infinity);
      let highest4 = v128.load(scores);
      for (let i = 4; i < padded; i += 4) highest4 = f32x4.pmax(highest4, v128.load(scores + (<usize>i << 2)));
      const highest = f32x4.splat(max(max(f32x4.extract_lane(highest4, 0), f32x4.extract_lane(highest4, 1)), max(f32x4.extract_lane(highest4, 2), f32x4.extract_lane(highest4, 3))));
      let sum = f32x4.splat(0);
      for (let i = 0; i < padded; i += 4) {
        const share = exponential(f32x4.sub(v128.load(scores + (<usize>i << 2)), highest));
        v128.store(scores + (<usize>i << 2), share);
        sum = f32x4.add(sum, share);
      }
      const inverseSum = <f32>1 / sumOfLanes(sum);
      const target = result + <usize>token * rowBytes + headAt;
      for (let i = 0; i < headSize; i += 4) v128.store(target + (<usize>i << 2), f32x4.splat(0));
      for (let source = 0; source < tokens; source++) {
        const share = f32x4.splat(load<f32>(scores + (<usize>source << 2)) * inverseSum), value = valuesAt + <usize>source * rowBytes + headAt;
        for (let i = 0; i < headSize; i += 4) {
          const at = <usize>i << 2;
          v128.store(target + at, f32x4.add(v128.load(target + at), f32x4.mul(share, v128.load(value + at))));
        }
      }
    }
  }
}

/** Scales a vector to length one, in place. */
function toUnitLength(vector: usize, size: i32): void {
  let squares = f32x4.splat(0);
  for (let i = 0; i < size; i += 4) { const value = v128.load(vector + (<usize>i << 2)); squares = f32x4.add(squares, f32x4.mul(value, value)); }
  const inverse = f32x4.splat(<f32>1 / sqrt<f32>(sumOfLanes(squares)));
  for (let i = 0; i < size; i += 4) { const at = vector + (<usize>i << 2); v128.store(at, f32x4.mul(v128.load(at), inverse)); }
}

/**
 * Encodes `tokens` token ids (u32, at `ids`) with the packed model at `model`: the average over the tokens,
 * through the model's final projection when it has one, at length one.
 * Returns the address of the vector: as many f32 values as the model's hidden size.
 */
export function encode(model: usize, ids: usize, tokens: i32): usize {
  const hidden = <i32>word(model, HIDDEN_SIZE), heads = <i32>word(model, HEAD_COUNT), inner = <i32>word(model, INNER_SIZE);
  const rows = <usize>(tokens * hidden) << 2;
  const values = word(model, SCRATCH), first = values + rows, second = first + rows, third = second + rows, fourth = third + rows;
  const wide = fourth + rows, quantised = wide + (<usize>(tokens * inner) << 2);
  const steps = quantised + <usize>(tokens * inner), scores = steps + (<usize>(tokens * 2 + 8) << 2);
  const tokenWeights = word(model, TOKEN_WEIGHTS), tokenScales = word(model, TOKEN_SCALES);
  const positions = word(model, POSITION_WEIGHTS), segment = word(model, SEGMENT_WEIGHTS);

  for (let token = 0; token < tokens; token++) {
    const id = load<u32>(ids + (<usize>token << 2));
    const source = tokenWeights + <usize>id * hidden, scale = v128.load32_splat(tokenScales + (<usize>id << 2));
    const target = values + (<usize>(token * hidden) << 2), position = positions + (<usize>(token * hidden) << 2);
    for (let i = 0; i < hidden; i += 4) {
      const at = <usize>i << 2;
      const meaning = f32x4.mul(f32x4.convert_i32x4_s(i32x4.extend_low_i16x8_s(i16x8.extend_low_i8x16_s(v128.load32_zero(source + i)))), scale);
      v128.store(target + at, f32x4.add(f32x4.add(meaning, v128.load(position + at)), v128.load(segment + at)));
    }
  }
  addAndNormalize(values, 0, tokens, hidden, word(model, INPUT_NORM_WEIGHT), word(model, INPUT_NORM_BIAS));

  let layer = word(model, LAYER_TABLE);
  for (let remaining = <i32>word(model, LAYER_COUNT); remaining > 0; remaining--) {
    quantizeRows(values, tokens, hidden, quantised, steps);
    multiply(quantised, steps, tokens, hidden, layer, hidden, first);
    multiply(quantised, steps, tokens, hidden, layer + MATRIX_BYTES, hidden, second);
    multiply(quantised, steps, tokens, hidden, layer + 2 * MATRIX_BYTES, hidden, third);
    attend(first, second, third, tokens, hidden, heads, fourth, scores);
    quantizeRows(fourth, tokens, hidden, quantised, steps);
    multiply(quantised, steps, tokens, hidden, layer + 3 * MATRIX_BYTES, hidden, first);
    addAndNormalize(values, first, tokens, hidden, word(layer, 24), word(layer, 25));
    quantizeRows(values, tokens, hidden, quantised, steps);
    multiply(quantised, steps, tokens, hidden, layer + 4 * MATRIX_BYTES, inner, wide);
    activate(wide, tokens * inner);
    quantizeRows(wide, tokens, inner, quantised, steps);
    multiply(quantised, steps, tokens, inner, layer + 5 * MATRIX_BYTES, hidden, first);
    addAndNormalize(values, first, tokens, hidden, word(layer, 26), word(layer, 27));
    layer += LAYER_BYTES;
  }

  for (let token = 1; token < tokens; token++) {
    const row = values + (<usize>(token * hidden) << 2);
    for (let i = 0; i < hidden; i += 4) {
      const at = <usize>i << 2;
      v128.store(values + at, f32x4.add(v128.load(values + at), v128.load(row + at)));
    }
  }
  toUnitLength(values, hidden);
  const projection = word(model, PROJECTION);
  if (!projection) return values;
  for (let output = 0; output < hidden; output++) {
    const row = projection + (<usize>(output * hidden) << 2);
    let sum = f32x4.splat(0);
    for (let i = 0; i < hidden; i += 4) sum = f32x4.add(sum, f32x4.mul(v128.load(values + (<usize>i << 2)), v128.load(row + (<usize>i << 2))));
    store<f32>(first + (<usize>output << 2), sumOfLanes(sum));
  }
  toUnitLength(first, hidden);
  return first;
}

/** Bytes of scratch memory `encode` needs for `tokens` tokens. */
export function scratchBytes(tokens: i32, hidden: i32, inner: i32): i32 {
  return (tokens * hidden * 5 + tokens * inner + tokens * 3 + 64) * 4 + tokens * inner;
}

/**
 * The dot product of one 8-bit vector with each of `rows` stored 8-bit vectors, as i32 at `result`.
 * This is the whole cost of applying a prompt to the collection.
 */
export function compare(vector: usize, stored: usize, rows: i32, size: i32, result: usize): void {
  for (let row = 0; row < rows; row++) {
    let sum = i32x4.splat(0);
    for (let i = 0; i < size; i += 16) {
      const a = v128.load(vector + i), b = v128.load(stored + i);
      sum = i32x4.add(sum, i32x4.dot_i16x8_s(i16x8.extend_low_i8x16_s(a), i16x8.extend_low_i8x16_s(b)));
      sum = i32x4.add(sum, i32x4.dot_i16x8_s(i16x8.extend_high_i8x16_s(a), i16x8.extend_high_i8x16_s(b)));
    }
    store<i32>(result + (<usize>row << 2), i32x4.extract_lane(sum, 0) + i32x4.extract_lane(sum, 1) + i32x4.extract_lane(sum, 2) + i32x4.extract_lane(sum, 3));
    stored += size;
  }
}
