/** What tidying does to a collection: which posts a prompt brings in, which ones make room, and which ones never go. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE, readAllPosts, readNote, transact } from '../lib/collection/database.js';
import { VectorTable } from '../lib/engine/vectors.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MESSAGE, POST_STATUS } from '../lib/messages.js';
import { defaultSettings } from '../lib/settings/settings.js';
import { createApp } from '../worker/app.js';
import { MAXIMUM_COLLECTED, MAXIMUM_UNCOLLECTED, UNCOLLECTED_DAYS } from '../lib/collection/limits.js';
import { placePosts, planTidying } from '../worker/tidy.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1000 * DAY;
const table = await VectorTable.create(async (path) => new Response(await readFile(path)));
const model = await createFakeEngine().load();
/** Thousands of posts say the same here, so every text is read once. @type {Map<string, object>} */
const readings = new Map();
const read = (/** @type {string} */ text) => readings.get(text) ?? readings.set(text, model.readPost(text)).get(text);
/** @param {string} text @param {object} [fields] @returns {any} */
const prompt = (text, fields = {}) => ({ id: text, name: '', text, enabled: true, collects: true, fingerprint: fingerprint(text), ...read(text), ...fields });
/** A collected post of yesterday; a higher row was seen later. @param {number} row @param {string} text @param {object} [fields] @returns {any} */
const post = (row, text, fields = {}) => ({ row, key: `x:${row}`, contentKey: `${row}`, site: 'x.com', url: '', author: '', authorUrl: '', text, at: NOW - DAY + row, ad: false, collected: true, favourite: false, kept: false, topic: null, answers: {}, ...read(text), ...fields });
/** The rows of a plan. @param {any[]} posts @param {any[]} [prompts] @param {Parameters<typeof planTidying>[2]} [options] */
function plan(posts, prompts = [], options = {}) {
  const { collect, drop } = planTidying(placePosts(posts, table, prompts, defaultSettings().strictness), NOW, options);
  return { collect: collect.map(({ row }) => row), drop: drop.map(({ row }) => row) };
}
const uncollected = { collected: false };
const rowsOf = (/** @type {number[]} */ rows) => [...rows].sort((a, b) => a - b);

describe('the plan', () => {
  it('collects what a prompt matches by now, and only that', () => {
    const posts = [post(1, 'robots', uncollected), post(2, 'nearly robots', uncollected), post(3, 'gardens', uncollected), post(4, 'foreign robots', uncollected)];
    expect(plan(posts, [prompt('robots')])).toEqual({ collect: [1], drop: [] });
  });

  it('believes a second opinion', () => {
    const answers = (/** @type {number} */ probability) => ({ [fingerprint('robots')]: { probability, by: 'browser', at: 1 } });
    const posts = [post(1, 'nearly robots', { ...uncollected, answers: answers(0.9) }), post(2, 'robots', { ...uncollected, answers: answers(0.1) })];
    expect(plan(posts, [prompt('robots')])).toEqual({ collect: [1], drop: [] });
  });

  it('forgets what was never collected after two weeks', () => {
    const [young, old] = [{ ...uncollected, at: NOW - (UNCOLLECTED_DAYS - 1) * DAY }, { ...uncollected, at: NOW - (UNCOLLECTED_DAYS + 1) * DAY }];
    const posts = [post(1, 'nearly robots', young), post(2, 'nearly robots', old), post(3, 'gardens', young), post(4, 'gardens', old), post(5, 'robots', { at: NOW - 400 * DAY })];
    const { collect, drop } = plan(posts, [prompt('robots')]);
    expect([collect, rowsOf(drop)]).toEqual([[], [2, 4]]);
  });

  it('gives possible matches their two weeks again when they were brought back from a file', () => {
    const posts = [post(1, 'nearly robots', { ...uncollected, at: NOW - 400 * DAY })];
    const droppedAfter = (/** @type {number} */ days) => plan(posts, [prompt('robots')], { restored: NOW - days * DAY }).drop.length;
    expect([droppedAfter(0), droppedAfter(UNCOLLECTED_DAYS - 1), droppedAfter(UNCOLLECTED_DAYS + 1)]).toEqual([0, 0, 1]);
  });

  it('forgets what matches nothing only when it is asked to', () => {
    const posts = [post(1, 'gardens', uncollected), post(2, 'nearly robots', uncollected), post(3, 'gardens'), post(4, 'gardens', { ...uncollected, kept: true })];
    expect(plan(posts, [prompt('robots')]).drop).toEqual([]);
    expect(plan(posts, [prompt('robots')], { forgets: true }).drop).toEqual([1]);
    expect(rowsOf(plan(posts, [], { forgets: true }).drop), 'nothing may match while no prompt collects').toEqual([1, 2]);
  });

  it('does not forget what a prompt may match that is switched off, or what the model has not read', () => {
    const posts = [post(1, 'nearly robots', uncollected), post(2, 'gardens', { ...uncollected, vector: null, familiar: false })];
    expect(plan(posts, [prompt('robots', { enabled: false }), prompt('music')], { forgets: true }).drop).toEqual([]);
  });

  it('does not forget a post that a second opinion refused: seen again, it would be asked about again', () => {
    const refused = { [fingerprint('robots')]: { probability: 0.1, by: /** @type {const} */ ('openai'), at: 1 } };
    const posts = [post(1, 'nearly robots', { ...uncollected, answers: refused }), post(2, 'gardens', { ...uncollected, answers: refused })];
    expect(plan(posts, [prompt('robots')], { forgets: true }).drop).toEqual([]);
    expect(rowsOf(plan(posts, [prompt('trains')], { forgets: true }).drop), 'nobody asks about a prompt that is gone').toEqual([1, 2]);
  });

  it('forgets the oldest of too many uncollected posts', () => {
    const posts = Array.from({ length: MAXIMUM_UNCOLLECTED + 2 }, (_, i) => post(i + 1, 'nearly robots', uncollected));
    expect(rowsOf(plan(posts, [prompt('robots')]).drop)).toEqual([1, 2]);
  });

  it('makes room exactly: first the oldest that no prompt matches any more, then the oldest', () => {
    const listed = Array.from({ length: MAXIMUM_COLLECTED }, (_, i) => post(i + 1, 'robots'));
    const earlier = [post(20_001, 'gardens'), post(20_002, 'gardens')];
    expect(rowsOf(plan([...listed, earlier[0]], [prompt('robots')]).drop)).toEqual([20_001]);
    expect(rowsOf(plan([...listed.slice(1), ...earlier], [prompt('robots')]).drop)).toEqual([20_001]);
    expect(rowsOf(plan([...listed, post(10_001, 'robots'), ...earlier], [prompt('robots')]).drop)).toEqual([1, 20_001, 20_002]);
    expect(rowsOf(plan([...listed, ...earlier]).drop), 'nothing is out of date while no prompt collects').toEqual([1, 2]);
  });

  it('makes room as exactly when there are too many uncollected posts as well', () => {
    const posts = Array.from({ length: MAXIMUM_COLLECTED + 5 }, (_, i) => post(i + 1, 'robots'));
    const others = Array.from({ length: MAXIMUM_UNCOLLECTED + 5 }, (_, i) => post(20_001 + i, 'nearly robots', uncollected));
    expect(rowsOf(plan([...posts, ...others], [prompt('robots')]).drop)).toEqual([1, 2, 3, 4, 5, 20_001, 20_002, 20_003, 20_004, 20_005]);
  });

  it('goes by the day a post was seen, not by when it was brought back from a file', () => {
    const posts = Array.from({ length: MAXIMUM_COLLECTED }, (_, i) => post(i + 1, 'robots'));
    expect(plan([...posts, post(10_001, 'robots', { at: 5 })]).drop).toEqual([10_001]);
  });

  it('never drops a favourite or a post the person kept, however old it is and whatever it says', () => {
    const marked = [post(1, 'gardens', { favourite: true }), post(2, 'gardens', { kept: true })];
    const posts = Array.from({ length: MAXIMUM_COLLECTED }, (_, i) => post(i + 3, 'robots'));
    expect(rowsOf(plan([...marked, ...posts], [prompt('robots')]).drop)).toEqual([3, 4]);
  });

  it('does not take a post the model has not read for one that matches nothing', () => {
    const waiting = { vector: null, familiar: false };
    expect(plan([post(1, 'gardens', { ...waiting, ...uncollected })], [prompt('robots')])).toEqual({ collect: [], drop: [] });
    const posts = Array.from({ length: MAXIMUM_COLLECTED - 1 }, (_, i) => post(i + 1, 'robots'));
    expect(plan([...posts, post(10_000, 'gardens', waiting), post(10_001, 'gardens')], [prompt('robots')]).drop).toEqual([10_001]);
  });
});

describe('in the worker', () => {
  const FEED = page('https://www.linkedin.com/feed/');
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** From now on it is so much later. @param {number} hours */
  function wait(hours) {
    const later = Date.now() + hours * HOUR - performance.now();
    vi.spyOn(Date, 'now').mockImplementation(() => later + performance.now());
  }

  async function start({ pause = async () => {}, fake = createFakeBrowser({ stored: { settings: { hasStarted: true, prompts: [{ id: 'robots', text: 'robots' }] } } }), engine = createFakeEngine() } = {}) {
    const { browser, told } = fake;
    const app = createApp({ browser, loadEngine: engine.load, LanguageModel: undefined, pause });
    await app.start();
    if (!engine.fails) await vi.waitFor(async () => expect(await readNote(app.database, NOTE.TIDIED)).toBeTruthy()); // what every start does
    const posts = async () => (await readAllPosts(app.database)).map(({ text, collected }) => `${text}${collected ? '' : '?'}`);
    const change = (/** @type {object} */ value) => send(app, { type: MESSAGE.CHANGE_SETTINGS, change: value });
    let number = 0;
    const offer = async (/** @type {string[]} */ ...texts) => (await send(app, { type: MESSAGE.POSTS, posts: texts.map((text) => ({ key: `li:urn:li:activity:${++number}`, text })) }, FEED)).results;
    return { app, posts, change, offer, told };
  }

  it('a new prompt finds posts that were seen before', async () => {
    const { posts, change, offer, told } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    expect(await offer('gardens', 'music')).toEqual([POST_STATUS.SKIPPED, POST_STATUS.SKIPPED]);
    await change({ type: 'add-prompt', prompt: { id: 'gardens', text: 'gardens' } });
    await vi.waitFor(() => expect(told).toContainEqual({ type: MESSAGE.CHANGED, rows: [1], removed: [] }));
    expect(await posts()).toEqual(['gardens', 'music?']);
  });

  it('trying out another strictness collects nothing for good', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('nearly robots', 'gardens');
    const tidied = await readNote(app.database, NOTE.TIDIED);
    for (const value of ['more', 'fewer', 'balanced']) await change({ type: 'set', name: 'strictness', value });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(await readNote(app.database, NOTE.TIDIED)).toBe(tidied);
    expect(await posts()).toEqual(['nearly robots?', 'gardens?']);
  });

  it('trying out another prompt loses no possible match', async () => {
    const { app, posts, change, offer } = await start();
    expect(await offer('nearly robots')).toEqual([POST_STATUS.POSSIBLE]);
    await change({ type: 'edit-prompt', id: 'robots', text: 'trains' });
    await app.tidy.run();
    await change({ type: 'edit-prompt', id: 'robots', text: 'robots' });
    await app.tidy.run();
    expect(await posts()).toEqual(['nearly robots?']);
  });

  it('what matched before a prompt was changed goes half a day after the last change, and not a post anybody can see', async () => {
    const { app, posts, change, offer } = await start();
    await offer('nearly robots', 'robots');
    await change({ type: 'edit-prompt', id: 'robots', text: 'gardens' });
    expect(await offer('nearly gardens')).toEqual([POST_STATUS.POSSIBLE]);
    await app.tidy.run(); // everything about the change is written then
    wait(11);
    await change({ type: 'edit-prompt', id: 'robots', text: 'gardens in the snow' });
    await app.tidy.run();
    wait(11);
    await app.tidy.whenDue();
    expect(await posts()).toEqual(['nearly robots?', 'robots', 'nearly gardens?']);
    wait(2);
    await app.tidy.whenDue();
    expect(await posts()).toEqual(['robots', 'nearly gardens?']);
    expect(await readNote(app.database, NOTE.FORGETTING)).toBe(0);
  });

  it('another strictness that no longer shows a possible match is like another prompt', async () => {
    const { app, posts, change, offer } = await start();
    await offer('nearly robots');
    // A little less alike than that: a possible match with "More" only.
    await app.collection.change([1], ({ vector }) => ({ vector: /** @type {Int8Array} */ (vector).map((value) => Math.round(value * 0.92)) }));
    await change({ type: 'set', name: 'strictness', value: 'more' });
    wait(13);
    await app.tidy.whenDue();
    await change({ type: 'set', name: 'strictness', value: 'balanced' });
    await app.tidy.run();
    expect(await posts()).toEqual(['nearly robots?']);
    wait(13);
    await app.tidy.whenDue();
    expect(await posts()).toEqual([]);
  });

  it('posts are still to be deleted when the time for it comes while it runs', async () => {
    const { app, posts, change, offer } = await start();
    await offer('nearly robots');
    await change({ type: 'edit-prompt', id: 'robots', text: 'gardens' });
    await app.tidy.run();
    const drop = app.collection.drop.bind(app.collection);
    vi.spyOn(app.collection, 'drop').mockImplementationOnce((rows) => {
      wait(13);
      return drop(rows);
    });
    await app.tidy.run();
    expect(await posts()).toEqual(['nearly robots?']);
    await app.tidy.whenDue();
    expect(await posts()).toEqual([]);
  });

  it('nothing is forgotten after a change when posts that match nothing are remembered from then on', async () => {
    const { app, posts, change, offer } = await start();
    await offer('nearly robots');
    await change({ type: 'edit-prompt', id: 'robots', text: 'music' });
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens');
    await change({ type: 'edit-prompt', id: 'robots', text: 'music at night' });
    await app.tidy.run();
    wait(13);
    await app.tidy.whenDue();
    expect(await posts()).toEqual(['nearly robots?', 'gardens?']);
  });

  it('what should have gone already does not wait again because a prompt is changed', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens');
    vi.spyOn(app.prompts, 'readAll').mockRejectedValue(new Error('no model'));
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    await change({ type: 'edit-prompt', id: 'robots', text: 'trains' });
    await app.tidy.run();
    expect(await posts()).toEqual(['gardens?']);
    vi.mocked(app.prompts.readAll).mockRestore();
    await app.tidy.whenDue();
    expect(await posts()).toEqual([]);
  });

  it('posts that match nothing go when remembering them is switched off; possible matches stay', async () => {
    const { posts, change, offer, told } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens', 'nearly robots', 'robots');
    expect(await posts()).toEqual(['gardens?', 'nearly robots?', 'robots']);
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    await vi.waitFor(() => expect(told).toContainEqual({ type: MESSAGE.CHANGED, rows: [], removed: [1] }));
    expect(await posts()).toEqual(['nearly robots?', 'robots']);
  });

  it('possible matches of a prompt that is switched off for a moment stay as well', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens', 'nearly robots');
    await change({ type: 'edit-prompt', id: 'robots', enabled: false });
    await change({ type: 'add-prompt', prompt: { id: 'trains', text: 'trains' } });
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    await vi.waitFor(async () => expect(await posts()).toEqual(['nearly robots?']));
    expect(await readNote(app.database, NOTE.FORGETTING)).toBe(0);
  });

  it('posts that match nothing go later when the model could not be started at that moment', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createFakeBrowser({ stored: { settings: { hasStarted: true, prompts: [{ id: 'robots', text: 'robots' }] } } });
    const first = await start({ fake });
    await first.change({ type: 'set', name: 'rememberSkipped', value: true });
    await first.offer('gardens', 'nearly robots');
    await transact(first.app.database, ['notes'], 'readwrite', (transaction) => { transaction.objectStore('notes').delete(NOTE.PROMPTS); });

    const engine = createFakeEngine();
    engine.fails = true;
    const second = await start({ fake, engine });
    await second.change({ type: 'set', name: 'rememberSkipped', value: false });
    expect(await second.posts()).toEqual(['gardens?', 'nearly robots?']);

    const third = await start({ fake });
    await vi.waitFor(async () => expect(await third.posts()).toEqual(['nearly robots?']));
  });

  it('a prompt that is added while it runs is not missed', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens');
    const { promise: gate, resolve: open } = Promise.withResolvers();
    const setNote = app.collection.setNote.bind(app.collection);
    app.collection.setNote = async (name, value) => {
      if (name === NOTE.TIDIED) await gate;
      await setNote(name, value);
    };
    const first = app.tidy.run();
    await change({ type: 'add-prompt', prompt: { id: 'gardens', text: 'gardens' } });
    open(undefined);
    await first;
    await vi.waitFor(async () => expect(await posts()).toEqual(['gardens']));
  });

  it('leaves the panel a moment to show a change, and is done once for all changes of that moment', async () => {
    const { promise: moment, resolve: pass } = Promise.withResolvers();
    const { app, change } = await start();
    app.environment.pause = () => /** @type {Promise<any>} */ (moment);
    const noted = vi.spyOn(app.collection, 'setNote');
    const runs = () => noted.mock.calls.filter(([name]) => name === NOTE.TIDIED).length;
    await change({ type: 'add-prompt', prompt: { id: 'gardens', text: 'gardens' } });
    await change({ type: 'set', name: 'strictness', value: 'more' });
    expect(runs()).toBe(0);
    pass(undefined);
    await vi.waitFor(() => expect(runs()).toBe(1));
    await app.tidy.run();
    expect(runs()).toBe(2);
  });

  it('is done at a start when the last time was half a day ago, not whenever Chrome wakes the worker', async () => {
    const { app } = await start();
    for (const [hours, isDue] of /** @type {const} */ ([[1, false], [11, false], [13, true]])) {
      const last = Date.now() - (hours * DAY) / 24;
      await app.collection.setNote(NOTE.TIDIED, last);
      await app.tidy.whenDue();
      expect((await readNote(app.database, NOTE.TIDIED)) !== last, `after ${hours} hours`).toBe(isDue);
    }
  });

  it('does what it was asked for while it was running', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens');
    const { promise: gate, resolve: open } = Promise.withResolvers();
    const drop = app.collection.drop.bind(app.collection);
    const dropping = vi.spyOn(app.collection, 'drop').mockImplementationOnce(async (rows) => {
      await gate;
      return drop(rows);
    });
    const first = app.tidy.run();
    await vi.waitFor(() => expect(dropping).toHaveBeenCalled());
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    open(undefined);
    await first;
    await vi.waitFor(async () => expect(await posts()).toEqual([]));
  });

  it('is asked twice, the second time while it runs, and forgets what came in between as well', async () => {
    const { app, posts, change, offer } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('gardens');
    const { promise: gate, resolve: open } = Promise.withResolvers();
    const drop = app.collection.drop.bind(app.collection);
    const dropping = vi.spyOn(app.collection, 'drop').mockImplementationOnce(async (rows) => {
      await gate;
      return drop(rows);
    });
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    await vi.waitFor(() => expect(dropping).toHaveBeenCalled());
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    await offer('music');
    await change({ type: 'set', name: 'rememberSkipped', value: false });
    open(undefined);
    await vi.waitFor(async () => expect(await posts()).toEqual([]));
  });

  it('changes nothing while the model cannot read the prompts', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { browser } = createFakeBrowser({ stored: { settings: { hasStarted: true, prompts: [{ id: 'robots', text: 'robots' }] } } });
    const engine = createFakeEngine();
    engine.fails = true;
    const app = createApp({ browser, loadEngine: engine.load, LanguageModel: undefined });
    await app.start();
    await app.collection.save([post(1, 'nearly robots', { ...uncollected, at: 1 })].map(({ row, ...fields }) => fields));
    await app.tidy.run();
    expect(await readAllPosts(app.database)).toHaveLength(1);
    expect(await readNote(app.database, NOTE.TIDIED)).toBe(undefined);
  });

  it('a full collection makes room, but is not read again for every few posts', async () => {
    const { app, change, offer, told } = await start();
    await change({ type: 'set', name: 'rememberSkipped', value: true });
    const full = MAXIMUM_COLLECTED + MAXIMUM_UNCOLLECTED;
    await transact(app.database, ['posts'], 'readwrite', (transaction) => {
      for (let i = 1; i <= full; i++) transaction.objectStore('posts').add(post(i, 'robots', { at: Date.now() - DAY + i, collected: i > MAXIMUM_UNCOLLECTED, ...(i > MAXIMUM_UNCOLLECTED ? {} : read('gardens')) }));
    });
    const reading = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const noted = vi.spyOn(app.collection, 'setNote');
    const runs = () => noted.mock.calls.filter(([name]) => name === NOTE.TIDIED).length;
    const scroll = () => offer(...Array.from({ length: 8 }, () => 'gardens'));
    for (let i = 0; i < 24; i++) await scroll();
    expect(runs()).toBe(0);
    await scroll();
    await vi.waitFor(() => expect(told).toContainEqual({ type: MESSAGE.CHANGED, rows: [], removed: expect.objectContaining({ length: 200 }) }));
    expect(await app.collection.count()).toBe(full);
    expect(runs()).toBe(1);
    await scroll();
    await app.tidy.whenFull(0);
    expect(runs()).toBe(1);
    expect(reading.mock.calls.every(([range]) => range !== undefined), 'the worker stands still while it is given everything at once').toBe(true);
  });
});
