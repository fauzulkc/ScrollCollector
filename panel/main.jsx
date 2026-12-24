import { render } from 'preact';
import { App } from './App.jsx';
import { Store } from './store.js';
import { applyTheme, bringTheme, startTheme } from './theme.js';

const store = new Store();
startTheme(() => store.changed());
store.subscribe(() => { if (store.state === 'open') applyTheme(store.settings.theme); });
render(<App store={store} />, /** @type {HTMLElement} */ (document.getElementById('panel')));
store.open().then(() => bringTheme(store));
