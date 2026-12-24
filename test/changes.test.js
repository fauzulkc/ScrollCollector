/** Every way settings can change, and every change that is refused with a sentence for the person. */
import { describe, expect, it } from 'vitest';
import { applyChange, RefusedChange } from '../lib/settings/changes.js';
import { defaultSettings, IGNORE_LISTS, MAXIMUM_IGNORED, MAXIMUM_NAME_LENGTH, MAXIMUM_PROMPTS, MAXIMUM_PROMPT_LENGTH, readSettings } from '../lib/settings/settings.js';

/** @param {any} value */
function frozen(value) {
  for (const part of Object.values(value)) if (part && typeof part === 'object') frozen(part);
  return Object.freeze(value);
}
const prompt = (/** @type {string} */ id, /** @type {object} */ fields = {}) => ({ id, name: '', text: `about ${id}`, enabled: true, collects: true, ...fields });
/** Settings nobody may modify. @param {object} [fields] */
const settingsWith = (fields = {}) => frozen(readSettings({ prompts: ['robots', 'gardens', 'music'].map((id) => prompt(id)), ...fields }));

/** @param {any} change @param {any} [settings] */
function changed(change, settings = settingsWith()) {
  const result = applyChange(settings, change);
  expect(readSettings(structuredClone(result)), 'complete and valid').toEqual(result);
  return result;
}
/** The sentence a change is refused with. @param {any} change @param {any} [settings] */
function refusal(change, settings = settingsWith()) {
  try {
    applyChange(settings, change);
  } catch (error) {
    if (error instanceof RefusedChange) return error.message;
    throw error;
  }
  return 'not refused';
}
const idsOf = (/** @type {any} */ { prompts }) => prompts.map((/** @type {any} */ { id }) => id);

describe('prompts', () => {
  it('are added at the end, or where they were before they were removed', () => {
    const added = changed({ type: 'add-prompt', prompt: { id: 'trains', text: '  Night\n trains ' } });
    expect(added.prompts.at(-1)).toEqual({ id: 'trains', name: '', text: 'Night\n trains', enabled: true, collects: true, colour: 3 });
    expect(idsOf(changed({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' }, at: 1 }))).toEqual(['robots', 'trains', 'gardens', 'music']);
    expect(changed({ type: 'add-prompt', prompt: { id: 'trains', name: ' Trains ', text: 'trains', collects: false } }).prompts.at(-1)).toMatchObject({ name: 'Trains', collects: false });
    expect(changed({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains', enabled: false } }).prompts.at(-1)).toMatchObject({ enabled: false, collects: true });
  });

  it('are changed one field at a time', () => {
    const settings = settingsWith({ prompts: [prompt('robots'), prompt('gardens', { name: 'Gardens', enabled: false, collects: false })] });
    const edited = (/** @type {object} */ change) => changed({ type: 'edit-prompt', id: 'gardens', ...change }, settings).prompts[1];
    for (const change of [{ text: 'vegetable gardens' }, { text: 'ABOUT gardens' }, { name: 'My gardens' }, { name: '' }, { enabled: true }, { collects: true }]) expect(edited(change)).toEqual({ ...settings.prompts[1], ...change });
    expect(edited({ text: ' vegetable gardens ' }).text).toBe('vegetable gardens');
  });

  it('are moved and removed', () => {
    expect(idsOf(changed({ type: 'move-prompt', id: 'music', to: 0 }))).toEqual(['music', 'robots', 'gardens']);
    expect(idsOf(changed({ type: 'move-prompt', id: 'robots', to: 1 }))).toEqual(['gardens', 'robots', 'music']);
    expect(idsOf(changed({ type: 'move-prompt', id: 'robots', to: 99 }))).toEqual(['gardens', 'music', 'robots']);
    expect(idsOf(changed({ type: 'move-prompt', id: 'robots', to: -5 }))).toEqual(['robots', 'gardens', 'music']);
    expect(idsOf(changed({ type: 'remove-prompt', id: 'gardens' }))).toEqual(['robots', 'music']);
  });

  const coloursOf = (/** @type {any} */ { prompts }) => Object.fromEntries(prompts.map((/** @type {any} */ { id, colour }) => [id, colour]));
  const three = { robots: 0, gardens: 1, music: 2 };

  it('keep their colours whatever happens to the list, and a new one gets the lowest that is free', () => {
    const edited = { type: 'edit-prompt', id: 'robots', name: 'Machines', text: 'old machines', enabled: false, collects: false, colour: 7 };
    for (const change of [{ type: 'move-prompt', id: 'music', to: 0 }, edited]) expect(coloursOf(changed(change)), change.type).toEqual(three);
    expect(coloursOf(changed({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' }, at: 0 }))).toEqual({ ...three, trains: 3 });
    const without = frozen(changed({ type: 'remove-prompt', id: 'robots' }));
    expect(coloursOf(without)).toEqual({ gardens: 1, music: 2 });
    expect(coloursOf(changed({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' } }, without))).toEqual({ gardens: 1, music: 2, trains: 0 });
  });

  it('come back with the colour they had, unless another one has it by now', () => {
    const settings = settingsWith();
    const back = { type: 'add-prompt', prompt: settings.prompts[1], at: 1 };
    const without = frozen(changed({ type: 'remove-prompt', id: 'gardens' }));
    expect(changed(back, without)).toEqual(settings);
    const taken = frozen(changed({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' } }, without));
    // Also when it comes back to a place before the one that has it.
    expect(coloursOf(changed({ ...back, at: 0 }, taken))).toEqual({ robots: 0, trains: 1, music: 2, gardens: 3 });
    for (const colour of [-1, 0.5, '1', MAXIMUM_PROMPTS, null]) expect(coloursOf(changed({ ...back, prompt: { ...settings.prompts[1], colour } }, without)), String(colour)).toEqual(three);
  });

  it('are refused when they say nothing, say too much, or are there already', () => {
    for (const text of ['', '   ', undefined, '!!!', '🎉']) {
      expect(refusal({ type: 'add-prompt', prompt: { id: 'new', text } }), String(text)).toBe('Write what you are looking for.');
      if (text !== undefined) expect(refusal({ type: 'edit-prompt', id: 'music', text })).toBe('Write what you are looking for.');
    }
    expect(refusal({ type: 'add-prompt', prompt: { id: 'new', text: 'x'.repeat(MAXIMUM_PROMPT_LENGTH + 1) } })).toBe('A prompt can have at most 1000 characters.');
    expect(refusal({ type: 'add-prompt', prompt: { id: 'robots', text: 'something else' } })).toBe('This prompt exists already.');
    expect(refusal({ type: 'add-prompt', prompt: { id: 'new', text: ' ABOUT  robots' } })).toBe('You already have a prompt with these words.');
    expect(refusal({ type: 'edit-prompt', id: 'music', text: 'About Robots' })).toBe('You already have a prompt with these words.');
    const full = settingsWith({ prompts: Array.from({ length: MAXIMUM_PROMPTS }, (_, i) => prompt(`p${i}`)) });
    expect(refusal({ type: 'add-prompt', prompt: { id: 'new', text: 'robots' } }, full)).toBe('There can be at most 50 prompts.');
  });

  it('that are gone cannot be changed', () => {
    for (const change of [{ type: 'edit-prompt', id: 'gone', name: 'x' }, { type: 'move-prompt', id: 'gone', to: 0 }, { type: 'remove-prompt', id: 'gone' }]) expect(refusal(change)).toBe('This prompt does not exist any more.');
  });

  it('keep a long name short', () => {
    expect(changed({ type: 'edit-prompt', id: 'music', name: 'x'.repeat(500) }).prompts[2].name).toHaveLength(MAXIMUM_NAME_LENGTH);
  });
});

describe('sites', () => {
  const added = (/** @type {any} */ { sites }) => sites.slice(defaultSettings().sites.length);
  const isOn = (/** @type {any} */ { sites }, /** @type {string} */ host) => sites.find((/** @type {any} */ site) => site.host === host)?.enabled;

  it('are added under one name, however they are typed', () => {
    let settings = settingsWith();
    for (const host of ['example.com', 'https://www.example.com/blog', 'EXAMPLE.com', 'http://example.com:80']) settings = changed({ type: 'set-site', host, enabled: true }, frozen(settings));
    expect(added(settings)).toEqual([{ host: 'example.com', enabled: true }]);
    expect(added(changed({ type: 'set-site', host: 'example.com', enabled: false }, frozen(settings)))).toEqual([{ host: 'example.com', enabled: false }]);
    expect(added(changed({ type: 'remove-site', host: 'www.example.com' }, frozen(settings)))).toEqual([]);
  });

  it('of the list are switched on and off under any of their hosts, but never removed', () => {
    const off = changed({ type: 'set-site', host: 'twitter.com', enabled: false });
    expect([isOn(off, 'x.com'), added(off)]).toEqual([false, []]);
    const on = changed({ type: 'set-site', host: 'https://m.facebook.com/', enabled: true }, settingsWith({ sites: [{ host: 'facebook.com', enabled: false }] }));
    expect([isOn(on, 'facebook.com'), added(on)]).toEqual([true, []]);
    for (const host of ['x.com', 'www.linkedin.com']) expect(refusal({ type: 'remove-site', host })).toBe('This site can be switched off but not removed.');
  });

  it('can be one blog or one part of a site that is switched off', () => {
    for (const [part, whole] of [['ada.medium.com', 'medium.com'], ['music.youtube.com', 'youtube.com']]) {
      const settings = changed({ type: 'set-site', host: part, enabled: true }, settingsWith({ sites: [{ host: whole, enabled: false }] }));
      expect([isOn(settings, whole), isOn(settings, part)], part).toEqual([false, true]);
    }
  });

  it('keep a switch of their own when an older version listed another door of the same site', () => {
    const before = settingsWith({ sites: [{ host: 'm.facebook.com', enabled: true }] });
    const after = changed({ type: 'set-site', host: 'm.facebook.com', enabled: false }, before);
    expect([isOn(after, 'm.facebook.com'), isOn(after, 'facebook.com')]).toEqual([false, true]);
    expect(isOn(changed({ type: 'set-site', host: 'facebook.com', enabled: false }, before), 'm.facebook.com')).toBe(true);
    expect(added(changed({ type: 'remove-site', host: 'm.facebook.com' }, before))).toEqual([]);
  });

  it('are refused when no website can have that name', () => {
    for (const host of ['', 'reddit', 'not a site', 'co.uk', undefined]) expect(refusal({ type: 'set-site', host, enabled: true })).toBe('That does not look like a website. Type its address, for example example.com.');
  });
});

describe('ignore lists', () => {
  const values = { authors: 'Bob Example', sites: 'example.org', topics: 't2', words: 'crypto', links: 'https://example.com/blog' };

  it.each(IGNORE_LISTS)('%s: an entry is added once and can be taken out again', (list) => {
    const value = values[list];
    const once = changed({ type: 'ignore', list, value });
    expect(once.ignored).toEqual({ ...defaultSettings().ignored, [list]: [value] });
    expect(changed({ type: 'ignore', list, value: ` ${value} ` }, frozen(once)).ignored[list]).toEqual([value]);
    expect(changed({ type: 'stop-ignoring', list, value }, frozen(once))).toEqual(settingsWith());
  });

  it('take out what was typed another way too', () => {
    const settings = settingsWith({ ignored: { authors: ['Bob Example'], sites: ['facebook.com'], links: ['https://example.com/blog'] } });
    expect(changed({ type: 'stop-ignoring', list: 'authors', value: 'bob  example' }, settings).ignored.authors).toEqual([]);
    expect(changed({ type: 'stop-ignoring', list: 'sites', value: 'm.facebook.com' }, settings).ignored.sites).toEqual([]);
    const kitchen = settingsWith({ ignored: { ...defaultSettings().ignored, authors: ['Ada’s Kitchen'] } });
    expect(changed({ type: 'ignore', list: 'authors', value: "Ada's Kitchen" }, kitchen).ignored.authors).toEqual(['Ada’s Kitchen']);
    expect(changed({ type: 'stop-ignoring', list: 'authors', value: "ada's kitchen" }, kitchen).ignored.authors).toEqual([]);
    expect(changed({ type: 'stop-ignoring', list: 'links', value: 'example.com/blog/' }, settings).ignored.links).toEqual([]);
  });

  it('take out an entry of an older version that is not accepted any more', () => {
    const settings = settingsWith({ ignored: { links: ['reddit'] } });
    expect(changed({ type: 'stop-ignoring', list: 'links', value: 'reddit' }, settings).ignored.links).toEqual([]);
  });

  it('refuse a sign by itself as a word, but let go of one that an older version took', () => {
    for (const value of ['#', '...', '!!!', '— —', '$', '\u200b']) expect(refusal({ type: 'ignore', list: 'words', value }), value).toBe('A word needs at least one letter, digit or emoji.');
    for (const value of ['#ad', 'c++', '7', '½', 'চাকরি', '求人', '🎉', '❤', '❤️', '☎', '🇧🇩', '#️⃣', '👩‍💻']) expect(changed({ type: 'ignore', list: 'words', value }).ignored.words, value).toEqual([value]);
    const settings = settingsWith({ ignored: { words: ['#', 'crypto'] } });
    expect(settings.ignored.words).toEqual(['#', 'crypto']);
    expect(changed({ type: 'stop-ignoring', list: 'words', value: '#' }, settings).ignored.words).toEqual(['crypto']);
  });

  it('refuse what they could never find', () => {
    for (const list of IGNORE_LISTS) expect(refusal({ type: 'ignore', list, value: '  ' }), list).not.toBe('not refused');
    expect(refusal({ type: 'ignore', list: 'authors', value: '' })).toBe('There is nothing to ignore.');
    expect(refusal({ type: 'ignore', list: 'sites', value: 'reddit' })).toBe('That does not look like a website. Type its address, for example example.com.');
    for (const value of ['reddit', 'not a url', 'abc', '@bob']) expect(refusal({ type: 'ignore', list: 'links', value }), value).toBe('That is not a link. Copy the whole address, for example https://example.com/a-post.');
    expect(refusal({ type: 'ignore', list: 'topics', value: 'Jobs' })).toBe('This topic does not exist.');
    for (const list of ['people', '__proto__', 'constructor', undefined]) {
      expect(refusal({ type: 'ignore', list, value: 'x' })).toBe('Unknown list.');
      expect(refusal({ type: 'stop-ignoring', list, value: 'x' })).toBe('Unknown list.');
    }
  });

  it('say when they are full, but not about something they hold already', () => {
    const full = settingsWith({ ignored: { words: Array.from({ length: MAXIMUM_IGNORED }, (_, i) => `word ${i}`) } });
    expect(refusal({ type: 'ignore', list: 'words', value: 'one more' }, full)).toBe('This list can hold at most 500 entries.');
    expect(changed({ type: 'ignore', list: 'words', value: 'WORD 7' }, full)).toEqual(full);
  });
});

describe('topics', () => {
  it('are hidden and shown', () => {
    const hidden = changed({ type: 'show-topic', topic: 't2', shown: false });
    expect(hidden.hiddenTopics).toEqual(['t2']);
    expect(changed({ type: 'show-topic', topic: 't2', shown: false }, frozen(hidden)).hiddenTopics).toEqual(['t2']);
    expect(changed({ type: 'show-topic', topic: 't2', shown: true }, frozen(hidden)).hiddenTopics).toEqual([]);
  });
});

describe('simple settings', () => {
  it.each([['hasStarted', true], ['paused', true], ['everySite', true], ['collectAds', true], ['rememberSkipped', true], ['strictness', 'fewer'], ['theme', 'dark']])('%s is set and changes nothing else', (name, value) => {
    expect(changed({ type: 'set', name, value })).toEqual({ ...settingsWith(), [name]: value });
  });

  it('are refused when there is no such setting or no such value, instead of falling back to the default', () => {
    const settings = settingsWith({ strictness: 'fewer', paused: true });
    for (const [name, value] of [['strictness', 'extreme'], ['strictness', undefined], ['theme', 'pink'], ['paused', 'no'], ['prompts', []], ['__proto__', {}], ['version', 9]]) {
      expect(refusal({ type: 'set', name, value }, settings), String(name)).toBe('This setting does not exist.');
    }
  });
});

describe('second opinions', () => {
  it('are changed in part', () => {
    const { secondOpinion } = settingsWith();
    expect(changed({ type: 'set-second-opinion', value: { cloud: 'openai' } }).secondOpinion).toEqual({ ...secondOpinion, cloud: 'openai' });
    expect(changed({ type: 'set-second-opinion', value: { perDay: 0, sendAuthor: true, browser: false } }).secondOpinion).toEqual({ ...secondOpinion, perDay: 0, sendAuthor: true, browser: false });
    const own = settingsWith({ secondOpinion: { openai: { address: 'http://localhost:1234/v1', model: 'small' } } });
    expect(changed({ type: 'set-second-opinion', value: { openai: { address: 'http://localhost:5678/v1/' } } }, own).secondOpinion.openai).toEqual({ address: 'http://localhost:5678/v1', model: 'small' });
    expect(changed({ type: 'set-second-opinion', value: { openai: { model: 'other' } } }, own).secondOpinion.openai).toEqual({ address: 'http://localhost:1234/v1', model: 'other' });
  });

  it('never go to another address than the one that was typed', () => {
    const own = settingsWith({ secondOpinion: { cloud: 'openai', openai: { address: 'https://ai.example.com/v1', model: 'small' } } });
    for (const address of ['http://ai.example.com/v1', 'ai.example.com', '', 'https://ada:secret@ai.example.com', 'https://ada@ai.example.com', 'http://[::1]:1234']) {
      expect(refusal({ type: 'set-second-opinion', value: { openai: { address, model: 'small' } } }, own), address).toBe('This address cannot be used. It has to begin with https://, or be on this computer.');
    }
  });

  it('take only a whole number of questions a day', () => {
    for (const perDay of [0, 1, 100_000]) expect(changed({ type: 'set-second-opinion', value: { perDay } }).secondOpinion.perDay).toBe(perDay);
    for (const perDay of [-1, 0.5, NaN, 100_001, '100', null]) expect(refusal({ type: 'set-second-opinion', value: { perDay } }), String(perDay)).toBe('Type a whole number from 0 to 100,000.');
  });

  it('know no other cloud service', () => {
    expect(refusal({ type: 'set-second-opinion', value: { cloud: 'somebody' } })).toBe('This service does not exist.');
  });
});

it('an unknown change is refused', () => {
  for (const type of ['delete-everything', undefined, 'constructor']) expect(refusal({ type })).toBe('Unknown change.');
});
