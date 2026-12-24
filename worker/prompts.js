/**
 * What the model read from the prompts. It is kept in the database (NOTE.PROMPTS), where the panel finds it too, so
 * that matching a post does not need the prompts to be read again after every start.
 */
import { NOTE, readNote } from '../lib/collection/database.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';

/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */
/** @typedef {import('../lib/settings/settings.js').Settings} Settings */

/** @param {import('./app.js').App} app */
export function createPrompts(app) {
  /** @type {Record<string, import('./model.js').Reading>|undefined} by fingerprint */
  let readings;
  /** One at a time: two callers must not read the same prompt twice. */
  let last = Promise.resolve();

  /** @param {Settings} settings */
  async function complete(settings) {
    readings ??= (await readNote(app.database, NOTE.PROMPTS)) ?? {};
    const known = /** @type {NonNullable<typeof readings>} */ (readings);
    if (settings.prompts.every(({ text }) => known[fingerprint(text)])) return;
    /** @type {typeof known} */
    const needed = {};
    // A change is read before it is saved. Until then the current prompts are needed as well.
    for (const { text } of [...app.settings.prompts, ...settings.prompts]) needed[fingerprint(text)] ??= known[fingerprint(text)] ?? (await app.model.readPrompt(text));
    await app.collection.setNote(NOTE.PROMPTS, needed);
    readings = needed;
    // The panel hears of a change when it is saved. Everything else that is read late it learns here.
    if (settings === app.settings) app.tell({ type: MESSAGE.CHANGED, settings: true });
  }

  return {
    /**
     * The prompts that are switched on, in the person's order. Fails when the model cannot be started.
     * @param {Settings} [settings]   default: the current ones
     * @returns {Promise<ReadPrompt[]>}
     */
    async read(settings = app.settings) {
      const work = last.then(() => complete(settings));
      last = work.catch(() => {});
      await work;
      return settings.prompts.filter((prompt) => prompt.enabled).map((prompt) => {
        const name = fingerprint(prompt.text);
        return { ...prompt, fingerprint: name, .../** @type {any} */ (readings)[name] };
      });
    },
    /** After the database was emptied or belongs to another model. */
    forget() {
      readings = undefined;
    }
  };
}
