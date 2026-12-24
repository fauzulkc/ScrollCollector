// @vitest-environment happy-dom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { applyChange } from '../lib/settings/changes.js';
import { defaultSettings, readSettings } from '../lib/settings/settings.js';
import { WhatChanged } from '../panel/WhatChanged.jsx';

afterEach(() => render(null, document.body));

describe('the note after an update', () => {
  it('says that unsent comments could have been saved, and goes away when it was read', () => {
    const store = { change: vi.fn() };
    render(<WhatChanged store={store} />, document.body);
    expect(document.body.textContent).toContain('a comment you had not sent yet');
    expect(document.body.textContent).toContain('Chrome still allows it every website');
    document.querySelector('button').click();
    expect(store.change).toHaveBeenCalledWith({ type: 'set', name: 'hasNews', value: false });
  });

  it('says in five points what is compared, fetched and kept, and for how long', () => {
    render(<WhatChanged store={{ change: vi.fn() }} />, document.body);
    const points = [...document.querySelectorAll('li')].map(({ textContent }) => textContent);
    expect(points).toHaveLength(5);
    expect(points[1]).toContain('Only posts you scroll past are compared and kept.');
    expect(points[1]).toContain(`Possible matches stay ${UNCOLLECTED_DAYS} days.`);
    expect(points[3]).toContain('When a post is stored, also as a possible match, its picture is fetched from the site that shows it');
    // What was removed because somebody never wanted it stored must not be left in the old list.
    expect(points[4]).toContain('stays on this computer for 30 days, in case you go back to it, and is then deleted. What you remove here is removed there too.');
    // Nobody reads a long one.
    expect(document.querySelector('.news').textContent.split(/\s+/).length).toBeLessThan(220);
  });

  it('is not shown to someone who starts with this version', () => {
    expect(defaultSettings().hasNews).toBe(false);
    expect(readSettings({ hasStarted: true }).hasNews).toBe(false);
    expect(applyChange(readSettings({ hasNews: true }), { type: 'set', name: 'hasNews', value: false }).hasNews).toBe(false);
  });
});
