/** Who may ask the worker what. Every message arrives here (lib/messages.js). */
import { MESSAGE, PAGE_MESSAGES } from '../lib/messages.js';
import { RefusedChange } from '../lib/settings/changes.js';

/** @typedef {(message: any, sender: chrome.runtime.MessageSender) => Promise<object|void>|object|void} Handler */

/** Thrown by a handler; `message` is a sentence for the person. */
export class Refusal extends Error {}

/**
 * @param {import('./app.js').App} app
 * @param {Record<string, Handler>} handlers   by message type
 * @returns {(message: any, sender: chrome.runtime.MessageSender, respond: (answer: object) => void) => boolean}
 */
export function createRouter(app, handlers) {
  const { runtime } = app.environment.browser;
  const ownPages = runtime.getURL('');

  return (message, sender, respond) => {
    const type = message?.type;
    if (sender.id !== runtime.id || typeof type !== 'string' || !Object.hasOwn(handlers, type)) return false;
    const fromPanel = String(sender.url ?? '').startsWith(ownPages);
    if (fromPanel === PAGE_MESSAGES.includes(type)) return false;

    const work = (async () => {
      // What the worker is doing, and why it cannot do anything else, can be said before it is ready.
      await (type === MESSAGE.GET_STATUS ? app.isUpgradeKnown : app.ready);
      return handlers[type](message, sender);
    })();
    if (fromPanel) app.model.giveWayTo(work);
    work.then(
      (answer) => respond({ ok: true, ...answer }),
      (error) => {
        const expected = error instanceof Refusal || error instanceof RefusedChange;
        if (!expected) console.error('[ScrollCollector]', type, error);
        respond(expected ? { ok: false, error: error.message } : { ok: false, error: 'Something went wrong. Please try again.', mayWorkNow: true });
      }
    );
    return true; // the answer comes later
  };
}
