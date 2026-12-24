/** Gets the picture of a post from the picture servers of its site, without saying who asks or for which page. */
import { isWithin } from '../sites.js';

/** Longest time for the whole picture, in milliseconds. */
const MAXIMUM_WAIT = 8000;
/** Largest picture that is read, in bytes. */
const MAXIMUM_SIZE = 8 * 1024 * 1024;

/**
 * @param {string} address
 * @param {readonly string[]} servers   match patterns (lib/sites.js)
 * @param {typeof globalThis.fetch} fetch
 * @returns {Promise<Blob>} fails when there is no picture that may be used
 */
export async function fetchPicture(address, servers, fetch) {
  if (!isFrom(address, servers)) throw new Error('This is not an address of a picture server of the site.');
  const response = await fetch(address, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store', // the browser's cache would keep the address
    signal: AbortSignal.timeout(MAXIMUM_WAIT) // also ends a download that was refused below
  });
  if (!isFrom(response.url, servers)) throw new Error('The picture server sent us somewhere else.');
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !response.body || !/^image\/(?!svg)/i.test(type)) throw new Error('This is not a picture.');
  if (Number(response.headers.get('content-length')) > MAXIMUM_SIZE) throw new Error('This picture is too large.');
  return new Blob(await readAll(response.body), { type });
}

/** @param {string} address @param {readonly string[]} servers */
function isFrom(address, servers) {
  const { protocol, hostname } = new URL(address);
  return protocol === 'https:' && servers.some((server) => {
    const host = server.slice('https://'.length, -'/*'.length);
    return host.startsWith('*.') ? isWithin(hostname, host.slice('*.'.length)) : hostname === host;
  });
}

/** A server can say a wrong size or none, so the bytes are counted. @param {ReadableStream<Uint8Array<ArrayBuffer>>} body */
async function readAll(body) {
  const reader = body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return parts;
    size += value.length;
    if (size > MAXIMUM_SIZE) throw new Error('This picture is too large.');
    parts.push(value);
  }
}
