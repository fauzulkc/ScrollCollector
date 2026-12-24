// @vitest-environment happy-dom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OLDER_LIST_DAYS, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { applyChange } from '../lib/settings/changes.js';
import { defaultSettings, MAXIMUM_IGNORED, readSettings } from '../lib/settings/settings.js';
import { WhatChanged } from '../panel/WhatChanged.jsx';
import { createFakeBrowser } from './helpers/fake-browser.js';

afterEach(() => render(null, document.body));

/** @param {object} [stored]   what the old version left */
const storeWith = (stored) => ({ change: vi.fn(), browser: createFakeBrowser({ stored }).browser });
const points = () => [...document.querySelectorAll('li')].map(({ textContent }) => textContent);

describe('the note after an update', () => {
  it('says that unsent comments could have been saved, and goes away when it was read', () => {
    const store = storeWith();
    render(<WhatChanged store={store} />, document.body);
    expect(document.body.textContent).toContain('a comment you had not sent yet');
    expect(document.body.textContent).toContain('Chrome still allows it every website');
    document.querySelector('button').click();
    expect(store.change).toHaveBeenCalledWith({ type: 'set', name: 'hasNews', value: false });
  });

  it('says in five points what is compared, fetched and kept, and for how long', () => {
    render(<WhatChanged store={storeWith({ configuration: { matchPrompt: 'boats', ignoredKeywords: ['raffle'] } })} />, document.body);
    const five = points();
    expect(five).toHaveLength(5);
    expect(five[1]).toContain('Only posts you scroll past are compared and kept.');
    expect(five[1]).toContain(`Possible matches stay ${UNCOLLECTED_DAYS} days.`);
    expect(five[3]).toContain('When a post is stored, also as a possible match, its picture is fetched from the site that shows it');
    expect(five[3]).toMatch(/^New posts get a small picture, once you press “Got it”\./);
    // What was removed because somebody never wanted it stored must not be left in the old list.
    expect(five[4]).toContain(`stays on this computer for ${OLDER_LIST_DAYS} days, in case you go back to it, and is then deleted. What you remove here is removed there too.`);
    // Nobody reads a long one.
    expect(document.querySelector('.news').textContent.split(/\s+/).length).toBeLessThan(220);
  });

  it('names first what there was no room for', async () => {
    const tag = (name, prompt = name) => ({ id: name, label: name, prompt, isLens: true });
    const trackedTags = [tag('Boats', 'harbours '.repeat(200)), ...Array.from({ length: 51 }, (_, i) => tag(`Tag ${i}`))];
    render(<WhatChanged store={storeWith({ configuration: { trackedTags, ignoredKeywords: Array.from({ length: MAXIMUM_IGNORED + 1 }, (_, i) => `word ${i}`) } })} />, document.body);
    await vi.waitFor(() => expect(points()).toHaveLength(6));
    expect(points()[0]).toBe('There was no room for everything. There can be 50 prompts: “Tag 49” and “Tag 50” were left out. A prompt can have 1,000 characters: “Boats” was cut. There can be 500 ignored words and as many links: the oldest one was left out.');
  });

  it('is not shown to someone who starts with this version', () => {
    expect(defaultSettings().hasNews).toBe(false);
    expect(readSettings({ hasStarted: true }).hasNews).toBe(false);
    expect(applyChange(readSettings({ hasNews: true }), { type: 'set', name: 'hasNews', value: false }).hasNews).toBe(false);
  });
});
