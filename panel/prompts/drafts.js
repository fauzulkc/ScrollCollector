/**
 * Prompts that are being written. Only saving or cancelling ends a draft: it outlives a change that arrives, another
 * page, and the panel itself, which the browser closes without asking.
 */
import { useState } from 'preact/hooks';

/** @typedef {{ name: string, text: string }} Draft */

/** The id of the draft that is no prompt yet. */
export const NEW = 'new';
/** @type {Readonly<Draft>} */
export const EMPTY = Object.freeze({ name: '', text: '' });

const KEPT = 'half-written-prompts';
const readDrafts = () => /** @type {Record<string, Draft|undefined>} */ (JSON.parse(localStorage.getItem(KEPT) ?? '{}'));

/** @returns {[ReturnType<typeof readDrafts>, (id: string, draft?: Draft) => void]} the drafts by prompt id; keeping nothing ends one */
export function useDrafts() {
  const [drafts, setDrafts] = useState(readDrafts);
  return [drafts, (id, draft) => {
    const next = { ...readDrafts(), [id]: draft };
    localStorage.setItem(KEPT, JSON.stringify(next));
    setDrafts(next);
  }];
}
