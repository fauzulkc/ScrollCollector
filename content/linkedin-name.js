/** Runs beside the page reader when a page of LinkedIn begins, right after linkedin-page.js: see linkedin-bridge.js. */
import { MEETING, sharedName } from './linkedin-bridge.js';

// A page that has a head may have scripts, and they would hear the name.
if (!document.head) document.dispatchEvent(new CustomEvent(MEETING, { detail: sharedName(crypto.randomUUID()) }));
