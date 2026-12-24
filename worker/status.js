/** The state of the extension in one object, sent to the panel whenever it changes. */
import { MESSAGE } from '../lib/messages.js';
import { describeKeys } from '../lib/settings/secrets.js';

/** @typedef {import('../lib/messages.js').Status} Status */

/** Several changes within this time are sent together. */
const TOGETHER = 100;
/** In chrome.storage.session: a page says only once that it is in trouble, and Chrome may stop the worker right after. */
const TROUBLED_KEY = 'troubledSites';

/** What went wrong, as the end of a sentence: the panel says more behind it. @param {unknown} error */
export const reasonOf = (error) => `${(error instanceof Error ? error.message : String(error)).replace(/[\s.]+$/, '')}.`;

/** @param {import('./app.js').App} app */
export function createStatus(app) {
  const { local, session } = app.environment.browser.storage;
  /** @type {Status} */
  const current = {
    model: { state: 'resting', error: '' },
    unread: 0,
    storeError: '',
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
    /** What the worker knew before Chrome stopped it. */
    async recall() {
      const { [TROUBLED_KEY]: troubledSites = [] } = /** @type {{ troubledSites?: string[] }} */ (await session.get(TROUBLED_KEY));
      current.troubledSites = troubledSites;
    },
    /** Reads what can change without the worker noticing. */
    async refresh() {
      status.set({ keys: await describeKeys(local) });
      await app.opinions.refresh();
    },
    /** Whether the posts of a site can be read. @param {string} site @param {boolean} isTroubled */
    noteTrouble(site, isTroubled) {
      if (current.troubledSites.includes(site) === isTroubled) return;
      const troubledSites = isTroubled ? [...current.troubledSites, site] : current.troubledSites.filter((other) => other !== site);
      status.set({ troubledSites });
      app.inBackground(session.set({ [TROUBLED_KEY]: troubledSites }));
    },
    /** @param {boolean} isStored   whether the last posts of a page, or of a file, could be stored */
    noteStoring(isStored) {
      const storeError = isStored ? '' : 'The last posts could not be stored, perhaps because this computer has no free space left.';
      if (storeError !== current.storeError) status.set({ storeError });
    },
    handlers: {
      async [MESSAGE.GET_STATUS]() {
        // During an update the settings are not there yet, and after a failed one the database may be closed.
        if (current.upgrade.state !== 'running' && current.upgrade.state !== 'failed') await status.refresh();
        return { status: current };
      }
    }
  };
  return status;
}
