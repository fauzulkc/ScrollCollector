/** The state of the extension in one object, sent to the panel whenever it changes. */
import { MESSAGE } from '../lib/messages.js';
import { describeKeys } from '../lib/settings/secrets.js';

/** @typedef {import('../lib/messages.js').Status} Status */

/** Several changes within this time are sent together. */
const TOGETHER = 100;

/** @param {import('./app.js').App} app */
export function createStatus(app) {
  /** @type {Status} */
  const current = {
    model: { state: 'resting', error: '' },
    unread: 0,
    upgrade: { state: 'none', error: '' },
    browser: { state: 'unsupported', error: '' },
    cloud: { state: 'off', provider: 'none', error: '', usedToday: 0 },
    waiting: 0,
    troubledSites: [],
    keys: { openai: { set: false, ending: '' }, jev: { set: false, ending: '' } }
  };
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer;

  const status = {
    current,
    /** @param {Partial<Status>} part */
    set(part) {
      Object.assign(current, part);
      timer ??= setTimeout(() => {
        timer = undefined;
        app.tell({ type: MESSAGE.STATUS, status: current });
      }, TOGETHER);
    },
    /** Reads what can change without the worker noticing. */
    async refresh() {
      status.set({ keys: await describeKeys(app.environment.browser.storage.local) });
      await app.opinions.refresh();
    },
    handlers: {
      async [MESSAGE.GET_STATUS]() {
        await status.refresh();
        return { status: current };
      }
    }
  };
  return status;
}
