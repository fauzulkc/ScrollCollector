/** What the two cloud services have in common: how a question is sent, and what their refusals mean. */
import { withoutKeys } from '../settings/secrets.js';
import { shorten } from '../text.js';
import { OpinionError } from './opinion.js';

/** Milliseconds. One word takes a second or two. */
const LONGEST_ANSWER = 10_000;
const LONGEST_DETAIL = 200;

/**
 * @typedef {object} Connection   a service the way the person set it up
 * @property {string} address     lib/settings/settings.js
 * @property {string} model
 * @property {string} key
 * @property {typeof fetch} fetch
 */
/** @typedef {Connection & { name: string }} CloudService */
/** @typedef {{ status: number, headers: Headers, content: any }} Reply   `content` is undefined when it is not JSON */

/**
 * @param {CloudService} service
 * @param {string} path   below the service's address
 * @param {object} body
 * @param {AbortSignal} signal
 * @returns {Promise<Reply>}
 */
export async function send({ name, address, key, fetch }, path, body, signal) {
  const limit = AbortSignal.timeout(LONGEST_ANSWER);
  try {
    const response = await fetch(address + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit', // Chrome would add the cookies of the service's website
      redirect: 'error', // the text goes to the address the person chose and nowhere else
      signal: AbortSignal.any([signal, limit])
    });
    return { status: response.status, headers: response.headers, content: parsed(await response.text()) };
  } catch {
    signal.throwIfAborted();
    if (limit.aborted) throw new OpinionError(`${name} did not answer within ${LONGEST_ANSWER / 1000} seconds.`, 'wait');
    throw new OpinionError(`${name} could not be reached. Check your connection and the address.`, 'wait');
  }
}

/** @param {string} text */
function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** @param {CloudService} service @param {Reply} reply   anything but 200 */
export function refusalOf({ name, model, key }, { status, headers, content }) {
  const kind = `${content?.error?.code} ${content?.error?.type}`;
  const detail = shorten(withoutKeys(detailOf(content), key), LONGEST_DETAIL);
  const says = detail && ` It says: ${detail}`;

  if (status === 401) return new OpinionError(`${name} refused the key. Enter a new one.`, 'stop');
  if (status === 402 || (status === 429 && /credit|quota|spend_limit|usage_limit/.test(kind))) return new OpinionError(`Your ${name} account has no credit left, or its limit is reached. Change that at ${name}, then test it here.`, 'stop');
  if (kind.includes('model_not_found') || (status === 404 && /\bmodel\b/i.test(detail))) return new OpinionError(`${name} does not offer you the model "${model}". Choose another one.`, 'stop');
  if (status === 404) return new OpinionError(`${name} was not found at this address. Check the address.`, 'stop');
  if (status === 403) return new OpinionError(`${name} does not allow this. Change that at ${name}, then test it here.${says}`, 'stop');
  if (status === 429) return new OpinionError(`${name} asks for a pause, because it got too many questions.`, 'wait', secondsToWait(headers));
  if (status >= 500) return new OpinionError(`${name} has trouble at the moment.`, 'wait', secondsToWait(headers));
  return new OpinionError(`${name} did not accept a question. If that happens often, check its settings or switch it off.${says}`, 'skip');
}

/** The service's own words, in any of the forms the services use. @param {any} content */
function detailOf(content) {
  return [content?.error ?? content?.detail ?? content].flat().map((part) => part?.message ?? part?.msg ?? part).filter((part) => typeof part === 'string').join(' ');
}

/** What the service asks for; 0 when it does not say. @param {Headers} headers */
function secondsToWait(headers) {
  const milliseconds = Number(headers.get('retry-after-ms'));
  if (milliseconds > 0) return milliseconds / 1000;
  const after = headers.get('retry-after') ?? '';
  return Number(after) || Math.max(0, (Date.parse(after) - Date.now()) / 1000 || 0); // seconds, or a date
}
