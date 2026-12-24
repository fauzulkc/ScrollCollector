// @vitest-environment happy-dom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('is not shown to someone who starts with this version', () => {
    expect(defaultSettings().hasNews).toBe(false);
    expect(readSettings({ hasStarted: true }).hasNews).toBe(false);
    expect(applyChange(readSettings({ hasNews: true }), { type: 'set', name: 'hasNews', value: false }).hasNews).toBe(false);
  });
});
