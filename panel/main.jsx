import { render } from 'preact';
import { App } from './App.jsx';
import { Store } from './store.js';
import { startTheme, useTheme } from './theme.js';

const store = new Store();
const applyTheme = () => useTheme(store.settings.theme);
startTheme(() => {
  applyTheme();
  store.changed();
});
render(<App store={store} />, /** @type {HTMLElement} */ (document.getElementById('panel')));
store.open().then(() => {
  applyTheme();
  store.subscribe(applyTheme);
});
