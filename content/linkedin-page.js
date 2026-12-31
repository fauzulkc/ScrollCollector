/** Runs in LinkedIn's own page when it begins, before any script of the page: see linkedin-bridge.js. */
import { answerFor, MEETING } from './linkedin-bridge.js';

// linkedin-name.js runs next. A page that has a head may have scripts: what they say here does not count.
document.addEventListener(MEETING, (event) => document.head || answerFor(/** @type {CustomEvent} */ (event).detail), { once: true });
