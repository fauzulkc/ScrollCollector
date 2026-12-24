/** Light or dark. The last choice is kept where it can be read before anything is drawn, so nothing flashes. */
import { MESSAGE } from '../lib/messages.js';

const KEPT = 'theme';
/** 0.11.0 kept the choice here and nowhere else. The worker cannot read this, so the panel makes it a setting. */
const KEPT_BEFORE = 'scrollcollector-theme';
/** @returns {any} */
const olderChoice = () => localStorage.getItem(KEPT_BEFORE);
const prefersDark = matchMedia('(prefers-color-scheme: dark)');

/** @param {'system'|'light'|'dark'} choice @returns {'light'|'dark'} */
export const theme = (choice) => (choice === 'system' ? (prefersDark.matches ? 'dark' : 'light') : choice);

/** @param {'system'|'light'|'dark'} choice */
export function applyTheme(choice) {
  choice = olderChoice() ?? choice;
  const { dataset } = document.documentElement;
  if (dataset.theme !== theme(choice)) dataset.theme = theme(choice);
  if (localStorage.getItem(KEPT) !== choice) localStorage.setItem(KEPT, choice);
}

/** Before the settings are read. @param {() => void} onSystemChange */
export function startTheme(onSystemChange) {
  applyTheme(/** @type {any} */ (localStorage.getItem(KEPT)) ?? 'system');
  prefersDark.addEventListener('change', onSystemChange);
}

/** Makes the choice of 0.11.0 a setting, once. @param {import('./store.js').Store} store */
export async function bringTheme(store) {
  const value = olderChoice();
  if (!value) return;
  const { ok } = await store.ask(MESSAGE.CHANGE_SETTINGS, { change: { type: 'set', name: 'theme', value } });
  await store.last; // the store has read the new settings
  if (ok) localStorage.removeItem(KEPT_BEFORE);
}
