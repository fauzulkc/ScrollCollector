/** The page reader. It runs on the pages of the sites a person has switched on (worker/pages.js). */
import { siteFor } from './sites/index.js';
import { watch } from './watcher.js';

/**
 * Chrome may start the reader in a page where it runs already, and then the older copy has to stop. The two share this,
 * and no script of the page can see it. It is a symbol, because <div id="name"> is `globalThis.name` for them, too.
 */
const STOP = Symbol.for('stops the page reader');
const shared = /** @type {Record<symbol, (() => void)|undefined>} */ (/** @type {unknown} */ (globalThis));

shared[STOP]?.();
shared[STOP] = watch(siteFor(location.hostname));
