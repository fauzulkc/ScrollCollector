/** What the model reads from words while a person is still writing them. */
import { useLayoutEffect, useState } from 'preact/hooks';
import { fingerprint } from '../../lib/matching/matching.js';
import { MESSAGE } from '../../lib/messages.js';

/** How long nothing is typed before the model is asked, in milliseconds. */
const PAUSE = 300;

/** @typedef {import('../../lib/engine/engine.js').Reading & { text: string }} TextReading */

/**
 * @param {import('../store.js').Store} store
 * @param {string} text
 * @returns {TextReading|'failed'|undefined} the last answer, which belongs to older words until the new ones are read
 */
export function useReading(store, text) {
  const [reading, setReading] = useState(/** @type {TextReading|'failed'|undefined} */ (undefined));
  const name = fingerprint(text);
  useLayoutEffect(() => {
    if (!text.trim()) return setReading(undefined);
    const known = store.readings[name];
    if (known) return setReading({ text, ...known });
    let isWanted = true;
    const pause = setTimeout(async () => {
      const { ok, vector, familiar, knowsLongWord } = await store.ask(MESSAGE.READ_PROMPT, { text });
      if (isWanted) setReading(ok ? { text, vector: Int8Array.from(vector), familiar, knowsLongWord } : 'failed');
    }, PAUSE);
    return () => {
      isWanted = false;
      clearTimeout(pause);
    };
  }, [name]);
  return reading;
}
