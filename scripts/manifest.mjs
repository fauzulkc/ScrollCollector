/** The manifest, made from the tables the code itself uses, so that the two cannot disagree. */
import { DEFAULT_SITES, EVERY_PAGE } from '../lib/sites.js';

/** @param {{ version: string }} package_ */
export function manifestOf({ version }) {
  const pages = DEFAULT_SITES.flatMap((site) => site.pages);
  const images = [...new Set(DEFAULT_SITES.flatMap((site) => site.images))];
  const linkedin = DEFAULT_SITES.filter((site) => site.host === 'linkedin.com').flatMap((site) => site.pages);
  return {
    manifest_version: 3,
    name: 'ScrollCollector',
    version,
    description: 'Collects the posts you scroll past that match your own words. A small model inside the extension decides, on your device.',
    minimum_chrome_version: '120',
    icons: { 16: 'icons/icon-16.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' },
    action: { default_title: 'Open ScrollCollector' },
    side_panel: { default_path: 'panel.html' },
    // A name of its own for every version: after an update of an unpacked extension, Chrome can go on running the old
    // file when the new one has the same name.
    background: { service_worker: `worker-${version}.js`, type: 'module' },
    content_scripts: [
      { matches: pages, js: ['content.js'], run_at: 'document_idle' },
      // In this order: the second tells the first a name that nobody else hears.
      { matches: linkedin, js: ['linkedin-page.js'], run_at: 'document_start', world: 'MAIN' },
      { matches: linkedin, js: ['linkedin-name.js'], run_at: 'document_start' }
    ],
    permissions: ['storage', 'unlimitedStorage', 'sidePanel', 'scripting'],
    host_permissions: [...pages, ...images],
    // A site the person adds: Chrome asks them for exactly that site.
    optional_host_permissions: [...EVERY_PAGE],
    content_security_policy: {
      // The worker fetches preview pictures and, when the person switched it on, asks the cloud service they chose.
      extension_pages: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    }
  };
}
