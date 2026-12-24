/** The packaged files of the engine. An error names the file that is missing or damaged. */

const ENCODER = 'lib/engine/encoder.wasm';

/** @param {(path: string) => Promise<Response>} open @param {string} path */
export async function openFile(open, path) {
  const file = await open(path).catch(() => null);
  if (!file?.ok) throw new Error(`${path} could not be opened`);
  return file;
}

/**
 * Starts the code of lib/engine/encoder.ts in a memory that belongs to the caller.
 * @param {(path: string) => Promise<Response>} open
 * @param {WebAssembly.Memory} memory
 * @returns {Promise<any>} its functions
 */
export async function startEncoder(open, memory) {
  const file = await openFile(open, ENCODER);
  try {
    const { instance } = await WebAssembly.instantiate(await file.arrayBuffer(), { env: { memory } });
    return instance.exports;
  } catch {
    throw new Error(`${ENCODER} is damaged`);
  }
}
