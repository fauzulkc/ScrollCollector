/** Light or dark. The last choice is kept where it can be read before anything is drawn, so nothing flashes. */

const KEPT = 'theme';
const prefersDark = matchMedia('(prefers-color-scheme: dark)');

/** @param {'system'|'light'|'dark'} choice @returns {'light'|'dark'} */
export const theme = (choice) => (choice === 'system' ? (prefersDark.matches ? 'dark' : 'light') : choice);

/** @param {'system'|'light'|'dark'} choice */
export function applyTheme(choice) {
  const { dataset } = document.documentElement;
  if (dataset.theme !== theme(choice)) dataset.theme = theme(choice);
  if (localStorage.getItem(KEPT) !== choice) localStorage.setItem(KEPT, choice);
}

/** Before the settings are read. @param {() => void} onSystemChange */
export function startTheme(onSystemChange) {
  applyTheme(/** @type {any} */ (localStorage.getItem(KEPT)) ?? 'system');
  prefersDark.addEventListener('change', onSystemChange);
}
