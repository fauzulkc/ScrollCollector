// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { MESSAGE } from '../lib/messages.js';
import { applyTheme, bringTheme, startTheme } from '../panel/theme.js';

/** Where 0.11.0 kept the choice. */
const KEPT_BEFORE = 'scrollcollector-theme';
const shown = () => document.documentElement.dataset.theme;
/** @param {boolean} ok whether the worker accepts a change */
const storeWith = (ok) => /** @type {any} */ ({ ask: vi.fn(async () => ({ ok })), last: Promise.resolve() });

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

it('the last choice is there before the settings are read', () => {
  startTheme(() => {});
  expect(shown()).toBe('light');
  applyTheme('dark');
  delete document.documentElement.dataset.theme;
  startTheme(() => {});
  expect(shown()).toBe('dark');
});

it('the choice of 0.11.0 is used at once and becomes a setting, once', async () => {
  localStorage.setItem(KEPT_BEFORE, 'dark');
  startTheme(() => {});
  expect(shown()).toBe('dark');
  applyTheme('system'); // what the settings say while they do not know it
  expect(shown()).toBe('dark');
  const store = storeWith(true);
  await bringTheme(store);
  expect(store.ask.mock.calls).toEqual([[MESSAGE.CHANGE_SETTINGS, { change: { type: 'set', name: 'theme', value: 'dark' } }]]);
  applyTheme('light');
  expect(shown()).toBe('light');
  await bringTheme(store);
  expect(store.ask).toHaveBeenCalledTimes(1);
});

it('the choice of 0.11.0 is tried again at the next start when the worker did not take it', async () => {
  localStorage.setItem(KEPT_BEFORE, 'dark');
  await bringTheme(storeWith(false));
  expect(localStorage.getItem(KEPT_BEFORE)).toBe('dark');
});
