/**
 * The service worker. Chrome starts it for an event and stops it after half a minute without one, so every listener
 * is added here, at once, and everything the worker needs is opened again by app.start().
 */
import { createApp } from './app.js';

const app = createApp();

// After an update, Chrome lets the old worker go on until it has nothing to do. This one takes over at once.
self.addEventListener('install', () => /** @type {any} */ (self).skipWaiting());
chrome.runtime.onMessage.addListener(app.onMessage);
// Chrome starts the worker for this event. The start itself reaches the open tabs, also when no event tells of it.
chrome.runtime.onInstalled.addListener(() => {});
for (const event of [chrome.permissions.onAdded, chrome.permissions.onRemoved]) {
  event.addListener(({ origins }) => {
    app.inBackground(app.pages.accessChanged(origins));
    app.inBackground(app.ready.then(() => app.opinions.refresh()));
  });
}
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

app.start();
