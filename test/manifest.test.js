/** What the extension asks Chrome for: exactly what it needs, and the same sites its code knows. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SITES, EVERY_PAGE, isReadable, pagesOf } from '../lib/sites.js';
import { defaultSettings, serviceAddress } from '../lib/settings/settings.js';
import { manifestOf } from '../scripts/manifest.mjs';

const manifest = manifestOf({ version: '0.12.0' });
const pages = DEFAULT_SITES.flatMap((site) => site.pages);
const images = DEFAULT_SITES.flatMap((site) => site.images);

describe('permissions', () => {
  it('are the four it cannot work without', () => {
    expect([...manifest.permissions].sort()).toEqual(['scripting', 'sidePanel', 'storage', 'unlimitedStorage']);
    expect(Object.keys(manifest).filter((name) => /permission|externally|accessible/.test(name)).sort()).toEqual(['host_permissions', 'optional_host_permissions', 'permissions']);
  });

  it('reach the known sites and their pictures; another site is asked for when the person adds it', () => {
    expect([...manifest.host_permissions].sort()).toEqual([...new Set([...pages, ...images])].sort());
    expect(manifest.optional_host_permissions).toEqual([...EVERY_PAGE]);
  });
});

describe('the page reader', () => {
  const [reader, ...others] = manifest.content_scripts;

  it('runs on every known site, and those are the ones that are switched on at first', () => {
    expect(reader).toEqual({ matches: pages, js: ['content.js'], run_at: 'document_idle' });
    for (const { host } of DEFAULT_SITES) {
      expect(reader.matches, host).toEqual(expect.arrayContaining([...pagesOf(host)]));
      expect(isReadable(host, defaultSettings()), host).toBe(true);
    }
  });

  it('gets help from inside the page on LinkedIn only, before the page begins, and tells the helper its name right after it has started', () => {
    const pagesOfLinkedIn = ['https://*.linkedin.com/*'];
    expect(others).toEqual([
      { matches: pagesOfLinkedIn, js: ['linkedin-page.js'], run_at: 'document_start', world: 'MAIN' },
      { matches: pagesOfLinkedIn, js: ['linkedin-name.js'], run_at: 'document_start' }
    ]);
    expect(DEFAULT_SITES[0].pages).toEqual(pagesOfLinkedIn);
  });
});

describe('the pages of the extension', () => {
  const rules = Object.fromEntries(manifest.content_security_policy.extension_pages.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]));

  it('run no code from elsewhere and are not shown inside other pages', () => {
    expect(rules).toMatchObject({ 'default-src': ["'none'"], 'script-src': ["'self'", "'wasm-unsafe-eval'"], 'style-src': ["'self'"], 'frame-ancestors': ["'none'"], 'form-action': ["'none'"], 'base-uri': ["'none'"] });
  });

  it('can reach every address that is accepted for a cloud service', () => {
    expect(rules['connect-src']).toEqual(["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*']);
    for (const address of ['https://api.example.com/v1', 'http://localhost:1234/v1', 'http://127.0.0.1:8080']) expect(serviceAddress(address)).toBe(address);
    for (const address of ['http://api.example.com/v1', 'http://[::1]:1234', 'http://192.168.0.7:1234']) expect(serviceAddress(address)).toBe('');
  });
});

it('the store takes its name, description and version', () => {
  expect(manifest.name.length).toBeLessThanOrEqual(75);
  expect(manifest.description.length).toBeLessThanOrEqual(132);
  expect(manifest).toMatchObject({ manifest_version: 3, version: '0.12.0' });
});
