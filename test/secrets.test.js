/** The keys of cloud services: kept for the worker, never shown, never in an error text. The keys here are invented. */
import { expect, it } from 'vitest';
import { describeKeys, readKey, withoutKeys, writeKey } from '../lib/settings/secrets.js';
import { createFakeBrowser } from './helpers/fake-browser.js';

const OPENAI = 'sk-invented-for-this-test-WXYZ';
const JEV = 'invented-for-this-test-too';
const NOT_SET = { set: false, ending: '' };

/** @param {object} [stored] */
function storageWith(stored = {}) {
  const { browser, local } = createFakeBrowser({ stored });
  return { storage: browser.storage.local, local };
}

it('a key can be entered, read by the worker, and removed', async () => {
  const { storage, local } = storageWith({ settings: { paused: true } });
  await writeKey(storage, 'openai', `  ${OPENAI}\n`);
  await writeKey(storage, 'jev', JEV);
  expect([await readKey(storage, 'openai'), await readKey(storage, 'jev')]).toEqual([OPENAI, JEV]);
  await writeKey(storage, 'openai', '');
  expect([await readKey(storage, 'openai'), await readKey(storage, 'jev')]).toEqual(['', JEV]);
  expect(local.get('settings')).toEqual({ paused: true });
});

it('two keys that are entered at once are both kept', async () => {
  const { storage } = storageWith();
  await Promise.all([writeKey(storage, 'openai', OPENAI), writeKey(storage, 'jev', JEV)]);
  expect([await readKey(storage, 'openai'), await readKey(storage, 'jev')]).toEqual([OPENAI, JEV]);
});

it('the panel only learns whether there is a key and how a long one ends', async () => {
  const { storage } = storageWith();
  expect(await describeKeys(storage)).toEqual({ openai: NOT_SET, jev: NOT_SET });
  await writeKey(storage, 'openai', OPENAI);
  await writeKey(storage, 'jev', 'short');
  expect(await describeKeys(storage)).toEqual({ openai: { set: true, ending: 'WXYZ' }, jev: { set: true, ending: '' } });
});

it('what cannot be a key is refused without repeating it, and the next one is taken', async () => {
  const { storage } = storageWith();
  for (const value of ['two words', 'x'.repeat(600)]) await expect(writeKey(storage, 'openai', value)).rejects.toThrow(/^This does not look like a key\.$/);
  await expect(writeKey(storage, /** @type {any} */ ('somebody'), OPENAI)).rejects.toThrow('Unknown service.');
  expect(await describeKeys(storage)).toEqual({ openai: NOT_SET, jev: NOT_SET });
  await writeKey(storage, 'openai', OPENAI);
  expect(await readKey(storage, 'openai')).toBe(OPENAI);
});

it('damaged storage is no key', async () => {
  for (const secrets of [undefined, null, 7, 'text', [], { openai: 7, jev: '' }, { somebody: 'x' }]) expect(await describeKeys(storageWith({ secrets }).storage)).toEqual({ openai: NOT_SET, jev: NOT_SET });
});

it('error texts lose everything that looks like a key', () => {
  expect(withoutKeys(`Key ${JEV} is wrong. Again: ${JEV}`, JEV)).toBe('Key [key] is wrong. Again: [key]');
  expect(withoutKeys(`Incorrect API key provided: ${OPENAI}.`)).toBe('Incorrect API key provided: [key].');
  expect(withoutKeys('Authorization: Bearer invented.for-this_test')).toBe('Authorization: Bearer [key]');
  expect(withoutKeys('{"api_key": "invented-for-this-test"}')).toBe('{"api_key": "[key]"}');
  expect(withoutKeys('x-api-key=invented-for-this-test&page=1')).toBe('x-api-key=[key]&page=1');
});

it('other error texts stay as they are', () => {
  for (const text of ['The task-scheduler-12345678 is busy.', 'No API key was sent.', '404']) expect(withoutKeys(text, 'abc')).toBe(text);
  expect([withoutKeys(undefined), withoutKeys(null), withoutKeys(404)]).toEqual(['', '', '404']);
});
