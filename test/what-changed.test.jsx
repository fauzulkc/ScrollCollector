// @vitest-environment happy-dom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyChange } from '../lib/settings/changes.js';
import { defaultSettings, readSettings } from '../lib/settings/settings.js';
import { WhatChanged } from '../panel/WhatChanged.jsx';

/** @param {(settings: import('../lib/settings/settings.js').Settings) => void} [prepare] */
function open(prepare = () => {}) {
  const settings = { ...defaultSettings(), hasStarted: true, hasNews: true };
  prepare(settings);
  const store = { settings, change: vi.fn() };
  const show = vi.fn();
  render(<WhatChanged store={store} show={show} />, document.body);
  const press = (/** @type {string} */ name) => [...document.querySelectorAll('button')].find((button) => button.textContent === name)?.click();
  return { store, show, press };
}

afterEach(() => render(null, document.body));

describe('the note after an update', () => {
  it('says that unsent comments could have been saved, and goes away when it was read', () => {
    const { store, press } = open();
    expect(document.body.textContent).toContain('a comment you had not sent yet');
    press('Got it');
    expect(store.change).toHaveBeenCalledWith({ type: 'set', name: 'hasNews', value: false });
  });

  it('mentions permission only to someone who added websites', () => {
    open();
    expect(document.body.textContent).not.toContain('permission');
    render(null, document.body);
    const { show, press } = open((settings) => settings.sites.push({ host: 'example.com', enabled: true }));
    expect(document.body.textContent).toContain('permission');
    press('Show sites');
    expect(show).toHaveBeenCalledWith('settings');
  });

  it('is not shown to someone who starts with this version', () => {
    expect(defaultSettings().hasNews).toBe(false);
    expect(readSettings({ hasStarted: true }).hasNews).toBe(false);
    expect(applyChange(readSettings({ hasNews: true }), { type: 'set', name: 'hasNews', value: false }).hasNews).toBe(false);
  });
});
