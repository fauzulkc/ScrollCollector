/** The page reader. It runs on the pages of the sites a person has switched on (worker/pages.js). */
import { siteFor } from './sites/index.js';
import { watch } from './watcher.js';

watch(siteFor(location.hostname));
