import { describe, expect, it, vi } from 'vitest';
import { MAXIMUM_PROMPTS } from '../lib/settings/settings.js';
import { DEFAULT_SITES } from '../lib/sites.js';
import { counted, dayOf, fullDate, listed, promptColour, promptName, siteColour, siteName, timeAgo } from '../panel/format.js';

// Before anything is imported. The clocks change there: the 25th of October 2026 has 25 hours.
vi.hoisted(() => { process.env.TZ = 'Europe/Berlin'; });

const at = (text) => new Date(text).getTime();

describe('numbers and lists', () => {
  it('are written as in a sentence', () => {
    expect([0, 1, 2, 1204].map((value) => counted(value, 'post'))).toEqual(['0 posts', '1 post', '2 posts', '1,204 posts']);
    expect(counted(2, 'match', 'matches')).toBe('2 matches');
    expect([[], ['Storms'], ['Storms', 'Visas'], ['Storms', 'Visas', 'Health']].map(listed)).toEqual(['', 'Storms', 'Storms and Visas', 'Storms, Visas and Health']);
  });
});

describe('times', () => {
  it('say how long ago it was, and later the day', () => {
    const now = at('2026-12-24T14:00:00');
    const ago = (text) => timeAgo(at(text), now);
    expect(ago('2026-12-24T13:59:30')).toBe('now');
    expect(ago('2026-12-24T14:00:20')).toBe('now');
    expect(ago('2026-12-24T13:55:00')).toBe('5 min');
    expect(ago('2026-12-24T11:00:00')).toBe('3 h');
    expect(ago('2026-12-23T23:00:00')).toBe('yesterday');
    expect(ago('2026-12-22T23:00:00')).toBe('22 Dec');
    expect(ago('2025-12-24T14:00:00')).toBe('24 Dec 2025');
    expect(fullDate(at('2026-12-24T14:05:00'))).toMatch(/Thursday.*24 December 2026.*14:05/);
  });

  it('count calendar days, also when the clocks change', () => {
    const now = at('2026-10-26T00:20:00');
    expect(dayOf(at('2026-10-26T00:10:00'), now)).toBe('Today');
    expect(dayOf(at('2026-10-25T00:10:00'), now)).toBe('Yesterday');
    expect(dayOf(at('2026-10-24T23:50:00'), now)).toMatch(/^Saturday,? 24 October$/);
    expect(dayOf(at('2025-10-24T12:00:00'), now)).toMatch(/2025$/);
    expect(timeAgo(at('2026-10-25T00:10:00'), now)).toBe('yesterday');
  });
});

describe('names and colours', () => {
  it('call a prompt by its name, or else by its words', () => {
    expect(promptName({ name: 'Visas', text: 'news about visas' })).toBe('Visas');
    expect(promptName({ name: '', text: 'news\n  about visas' })).toBe('news about visas');
  });

  it('call a site by its name, or else by its address', () => {
    expect(siteName(DEFAULT_SITES[0].host)).toBe(DEFAULT_SITES[0].name);
    expect(siteName('garden.example.org')).toBe('garden.example.org');
  });

  it('give every site its own colour, always the same, and every number of a prompt another one', () => {
    const hosts = [...DEFAULT_SITES.map(({ host }) => host), 'garden.example.org'];
    expect(new Set(hosts.map(siteColour)).size).toBe(hosts.length);
    expect(hosts.map(siteColour)).toEqual(hosts.map(siteColour));
    expect(new Set(Array.from({ length: MAXIMUM_PROMPTS }, (_, i) => promptColour(i))).size).toBe(MAXIMUM_PROMPTS);
  });
});
