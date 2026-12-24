/** Settings are read from a place that can hold anything: an older version, half an object, or damage. */
import { describe, expect, it } from 'vitest';
import { TOPICS } from '../lib/matching/topics.js';
import { DEFAULT_SITES, normalizeHost } from '../lib/sites.js';
import { choicesIn, defaultSettings, IGNORE_LISTS, MAXIMUM_IGNORED, MAXIMUM_NAME_LENGTH, MAXIMUM_PROMPTS, MAXIMUM_PROMPT_LENGTH, readSettings, serviceAddress, STRICTNESS, THEMES } from '../lib/settings/settings.js';
import { asText } from '../lib/text.js';

const prompt = { id: 'p1', name: 'Robots', text: 'Posts about robots', enabled: false, collects: false, colour: 3 };
/** What a person who has used everything has stored. */
const used = {
  ...defaultSettings(),
  hasStarted: true, paused: true, prompts: [prompt, { ...prompt, id: 'p2', name: '', colour: 0 }], strictness: 'more', everySite: true, collectAds: true, rememberSkipped: true, theme: 'dark',
  sites: [...defaultSettings().sites.map((site) => ({ ...site, enabled: site.host !== 'x.com' })), { host: 'example.com', enabled: true }],
  ignored: { authors: ['Bob'], sites: ['ada.medium.com'], topics: ['t2'], words: ['crypto', '番茄'], links: ['https://example.com/blog'] },
  hiddenTopics: ['t3'],
  secondOpinion: { browser: false, cloud: 'jev', sendAuthor: true, perDay: 0, openai: { address: 'http://localhost:1234/v1', model: 'small' }, jev: { address: 'https://jev.example.com', model: 'big' } }
};

/** Whatever was stored, these must hold, or a page of the panel breaks. @param {any} settings */
function expectValid(settings) {
  expect(Object.keys(settings).sort()).toEqual(Object.keys(defaultSettings()).sort());
  for (const name of ['hasStarted', 'paused', 'everySite', 'collectAds', 'rememberSkipped']) expect(typeof settings[name], name).toBe('boolean');
  expect(STRICTNESS).toContain(settings.strictness);
  expect(THEMES).toContain(settings.theme);
  expect(settings.prompts.length).toBeLessThanOrEqual(MAXIMUM_PROMPTS);
  expect(new Set(settings.prompts.map((/** @type {any} */ { id }) => id)).size).toBe(settings.prompts.length);
  const colours = settings.prompts.map((/** @type {any} */ { colour }) => colour);
  expect(colours.every((/** @type {any} */ colour, /** @type {number} */ at) => Number.isInteger(colour) && colour >= 0 && colour < MAXIMUM_PROMPTS && colours.indexOf(colour) === at), `one of its own for every prompt: ${colours}`).toBe(true);
  for (const { id, name, text, enabled, collects } of settings.prompts) {
    expect(id).toMatch(/./);
    expect(name.length).toBeLessThanOrEqual(MAXIMUM_NAME_LENGTH);
    expect(text.trim()).toBe(text);
    expect(text).not.toBe('');
    expect(text.length).toBeLessThanOrEqual(MAXIMUM_PROMPT_LENGTH);
    expect([typeof enabled, typeof collects]).toEqual(['boolean', 'boolean']);
  }
  const hosts = settings.sites.map((/** @type {any} */ { host }) => host);
  expect(hosts.slice(0, DEFAULT_SITES.length)).toEqual(DEFAULT_SITES.map(({ host }) => host));
  expect(new Set(hosts).size).toBe(hosts.length);
  for (const host of hosts) expect(normalizeHost(host)).toBe(host);
  for (const list of IGNORE_LISTS) {
    expect(settings.ignored[list].length).toBeLessThanOrEqual(MAXIMUM_IGNORED);
    for (const entry of settings.ignored[list]) expect(entry.trim(), list).not.toBe('');
  }
  for (const id of [...settings.hiddenTopics, ...settings.ignored.topics]) expect(TOPICS.map((topic) => topic.id)).toContain(id);
  const { browser, cloud, sendAuthor, perDay, openai, jev } = settings.secondOpinion;
  expect([typeof browser, typeof sendAuthor]).toEqual(['boolean', 'boolean']);
  expect(['none', 'openai', 'jev']).toContain(cloud);
  expect(Number.isInteger(perDay) && perDay >= 0).toBe(true);
  for (const service of [openai, jev]) expect(serviceAddress(service.address)).toBe(service.address);
}

describe('stored settings', () => {
  it('are the default ones when nothing is stored', () => {
    for (const nothing of [undefined, null, {}, [], 'settings', 7]) expect(readSettings(nothing)).toEqual(defaultSettings());
    expectValid(defaultSettings());
  });

  it('come back as they were stored', () => {
    expect(readSettings(structuredClone(used))).toEqual(used);
    expectValid(used);
  });

  it('are a new object every time, so that nobody changes the default by accident', () => {
    readSettings({}).ignored.words.push('robots');
    readSettings({}).sites[0].enabled = false;
    expect(readSettings({})).toEqual(defaultSettings());
  });

  it('keep every choice that is there when others are missing', () => {
    for (const [name, value] of Object.entries(used)) expect(readSettings({ [name]: value }), name).toEqual({ ...defaultSettings(), [name]: value });
    expect(readSettings({ secondOpinion: { cloud: 'openai' } }).secondOpinion).toEqual({ ...defaultSettings().secondOpinion, cloud: 'openai' });
    expect(readSettings({ ignored: { words: ['robots'] } }).ignored).toEqual({ ...defaultSettings().ignored, words: ['robots'] });
    expect(readSettings({ prompts: [{ id: 'p', text: 'robots' }] }).prompts).toEqual([{ id: 'p', name: '', text: 'robots', enabled: true, collects: true, colour: 0 }]);
    expect(readSettings({ sites: [{ host: 'example.com' }] }).sites.at(-1)).toEqual({ host: 'example.com', enabled: true });
  });

  it('are complete and valid whatever is in one of their places', { timeout: 30_000 }, () => {
    const wrong = [undefined, null, 0, 1, -1, NaN, Infinity, 0.5, 1e9, '', 'x', 'true', true, false, [], {}, [null], [undefined], [[]], [{}], ['', ' ', 'x'], [1, 2], { length: 3 }, { length: -1 }, [{ id: 'p' }, { id: 7, text: 'x' }, { id: '', text: 'x' }, { text: 'x' }, { id: 'p', text: 7 }]];
    const put = (/** @type {any} */ target, /** @type {string[]} */ path, /** @type {unknown} */ value) => {
      const copy = structuredClone(target);
      path.slice(0, -1).reduce((part, name) => part[name], copy)[/** @type {string} */ (path.at(-1))] = value;
      return copy;
    };
    const paths = [...Object.keys(used).map((name) => [name]), ...Object.keys(used.ignored).map((name) => ['ignored', name]), ...Object.keys(used.secondOpinion).map((name) => ['secondOpinion', name]), ['secondOpinion', 'openai', 'address'], ['secondOpinion', 'openai', 'model'], ['prompts', '0'], ['prompts', '0', 'id'], ['prompts', '0', 'text'], ['prompts', '0', 'enabled'], ['prompts', '1', 'colour'], ['sites', '1'], ['sites', '1', 'host'], ['sites', '1', 'enabled']];
    for (const path of paths) for (const value of wrong) expectValid(readSettings(put(used, path, value)));
  });

  it('do not grow without limit', () => {
    const settings = readSettings({
      prompts: Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, name: 'n'.repeat(5000), text: `${i} ${'x'.repeat(50_000)}` })),
      ignored: { words: Array.from({ length: 5000 }, (_, i) => `word ${i} ${'x'.repeat(5000)}`) },
      hiddenTopics: Array.from({ length: 5000 }, () => 't1')
    });
    expectValid(settings);
    expect(settings.hiddenTopics).toEqual(['t1']);
  });

  it('are the same when they are read once more', () => {
    const cut = { prompts: [{ id: 'p', name: `${'x'.repeat(59)} yz`, text: `${'x'.repeat(999)} yz` }], ignored: { words: [`${'x'.repeat(1999)} yz`] } };
    for (const stored of [used, cut]) expect(readSettings(readSettings(stored))).toEqual(readSettings(stored));
  });

  it('name every site and every ignored site once, and as the browser does', () => {
    const { sites, ignored } = readSettings({
      sites: [{ host: 'www.example.com' }, { host: 'https://example.com/blog', enabled: false }, { host: 'bücher.de', enabled: true }, { host: 'nonsense' }],
      ignored: { sites: ['https://www.example.com/', 'example.com', 'm.facebook.com', 'ada.medium.com', 'nonsense'] }
    });
    expect(sites.slice(DEFAULT_SITES.length)).toEqual([{ host: 'example.com', enabled: false }, { host: 'xn--bcher-kva.de', enabled: true }]);
    expect(ignored.sites).toEqual(['example.com', 'facebook.com', 'ada.medium.com']);
  });
});

describe('the colours of prompts', () => {
  /** What becomes of the numbers of a stored list. @param {unknown[]} colours */
  const coloursOf = (colours) => readSettings({ prompts: colours.map((colour, i) => ({ id: `p${i}`, text: `robots ${i}`, colour })) }).prompts.map(({ colour }) => colour);

  it('are those of the places in a list that an older version stored without any, as they always were', () => {
    expect(coloursOf([undefined, undefined, undefined])).toEqual([0, 1, 2]);
  });

  it('stay with their prompts, and a prompt without one of its own gets the lowest that is free', () => {
    expect(coloursOf([2, 0, 1])).toEqual([2, 0, 1]);
    expect(coloursOf([undefined, 0, 5, 5, -1, 1.5, '2', MAXIMUM_PROMPTS])).toEqual([1, 0, 5, 2, 3, 4, 6, 7]);
    expect(new Set(coloursOf(Array(MAXIMUM_PROMPTS).fill(7))).size).toBe(MAXIMUM_PROMPTS);
  });
});

describe('what is stored of settings', () => {
  it('gives the same settings again', () => {
    for (const settings of [used, defaultSettings()]) expect(readSettings(choicesIn(settings))).toEqual(settings);
  });

  it('is what the person has chosen: a later version can have other defaults, and other models of a cloud service', () => {
    const { version, sites, ignored } = defaultSettings();
    const untouched = { version, prompts: [], sites, ignored, hiddenTopics: [], secondOpinion: { openai: {}, jev: {} } };
    expect(choicesIn(defaultSettings())).toEqual(untouched);
    const { secondOpinion } = defaultSettings();
    expect(choicesIn({ ...defaultSettings(), hasStarted: true, secondOpinion: { ...secondOpinion, cloud: 'openai', openai: { ...secondOpinion.openai, model: 'small' } } }))
      .toEqual({ ...untouched, hasStarted: true, secondOpinion: { cloud: 'openai', openai: { model: 'small' }, jev: {} } });
  });
});

describe('the address of a cloud service', () => {
  it('is https, or on this computer', () => {
    expect(serviceAddress('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    expect(serviceAddress('https://api.example.com:8443')).toBe('https://api.example.com:8443');
    expect(serviceAddress('http://localhost:1234/v1')).toBe('http://localhost:1234/v1');
    expect(serviceAddress('http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234');
  });

  it.each(['', 'api.example.com', 'http://api.example.com', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://[::1]:1234', 'https://ada:secret@api.example.com', 'javascript:alert(1)', 'file:///etc/passwd', null, undefined, 7])('%j is refused', (address) => {
    expect(serviceAddress(address)).toBe('');
  });
});

it('a text is cut without leaving half an emoji or a space at the end', () => {
  expect(asText('ab🍅', 3)).toBe('ab');
  expect(asText('ab cd', 3)).toBe('ab');
  expect(asText('  ab \n cd ', 10)).toBe('ab cd');
  expect(asText(7, 10)).toBe('');
});
