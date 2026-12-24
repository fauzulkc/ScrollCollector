/**
 * What Chrome lets the extension read and contact. Chrome's question can only be opened inside a click or a key press,
 * so askFor() is called before anything is awaited.
 */
import { useEffect, useState } from 'preact/hooks';
import { EVERY_PAGE, isWithin, pagesOf } from '../../lib/sites.js';

/** @typedef {import('../store.js').Store} Store */

/** Stands for every website in what useAccess() returns. */
export const EVERYWHERE = '*';

/**
 * Chrome does not ask for what it allows already, but it compares by the letter: while it allows every website, it
 * still asks about a single one. It fails where a company has forbidden it.
 * @param {Store} store
 * @param {readonly string[]} origins
 * @returns {Promise<boolean>} allowed
 */
export const askFor = (store, origins) => store.browser.permissions.request({ origins: [...origins] }).catch(() => false);

/** @param {Store} store @param {readonly string[]} origins */
export const giveBack = (store, origins) => store.browser.permissions.remove({ origins: [...origins] });

/**
 * Gives back the access to a site that is no longer on the list. Chrome takes everything below it away as well, so it
 * is kept while another site of the list lies there: Hacker News would stop working together with ycombinator.com.
 * @param {Store} store
 * @param {string} host
 */
export async function giveSiteBack(store, host) {
  if (!store.settings.sites.some((site) => isWithin(site.host, host))) await giveBack(store, pagesOf(host));
}

/**
 * Gives back the access to every website. Chrome takes the default sites away with it and returns them when the
 * extension starts again, so it does that at once. This page closes.
 * @param {Store} store
 */
export async function giveEverythingBack(store) {
  if (await giveBack(store, EVERY_PAGE)) store.browser.runtime.reload();
}

/**
 * Whether Chrome lets the extension read each site of the list, and EVERYWHERE. A person can take that back in Chrome at
 * any time; the worker reports it like a change of settings, so it is looked up again whenever those change.
 * @param {Store} store
 * @returns {Map<string, boolean>} without the sites Chrome has not answered for yet
 */
export function useAccess({ settings, browser }) {
  const [access, setAccess] = useState(/** @type {Map<string, boolean>} */ (new Map()));
  useEffect(() => {
    let isCurrent = true;
    const places = [...settings.sites.map(({ host }) => ({ name: host, origins: pagesOf(host) })), { name: EVERYWHERE, origins: EVERY_PAGE }];
    Promise.all(places.map(({ origins }) => browser.permissions.contains({ origins: [...origins] }))).then((answers) => {
      if (isCurrent) setAccess(new Map(places.map(({ name }, i) => [name, answers[i]])));
    });
    return () => {
      isCurrent = false;
    };
  }, [settings]);
  return access;
}
