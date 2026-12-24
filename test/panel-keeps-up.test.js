/**
 * The panel only works out again what has changed. Here long random sequences of everything that can happen to a
 * collection are played, and after every step the panel has to know and show exactly what a panel does that is opened
 * at that moment. A sequence is always the same for its seed, so a failure can be played again.
 */
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DIMENSIONS, VECTOR_SCALE, VectorTable } from '../lib/engine/vectors.js';
import { fingerprint } from '../lib/matching/matching.js';
import { TOPIC_LAYER } from '../lib/matching/topic-layer.js';
import { TOPICS } from '../lib/matching/topics.js';
import { MESSAGE } from '../lib/messages.js';
import { applyChange, RefusedChange } from '../lib/settings/changes.js';
import { defaultSettings, SETTINGS_KEY } from '../lib/settings/settings.js';
import { countFinds, listOf, studyAfter } from '../panel/prompts/finds.js';
import { Store } from '../panel/store.js';
import { arrange, IGNORED, NO_CHOICES } from '../panel/view.js';

/** What the database holds that is opened next. @type {{ current: World }} */
const world = vi.hoisted(() => ({ current: /** @type {any} */ (undefined) }));
vi.mock('../lib/collection/database.js', async (importOriginal) => ({
  ...(await importOriginal()),
  openDatabase: async () => world.current,
  readAllPosts: async (database) => structuredClone([...database.posts.values()].sort((one, other) => one.row - other.row)),
  readPosts: async (database, rows) => structuredClone([...new Set(rows)].sort((one, other) => one - other).flatMap((row) => database.posts.get(row) ?? [])),
  readNote: async (database) => structuredClone(database.readings)
}));

/** @type {Buffer} */
let encoder;
/** Every other panel uses the same table: a new one each time would take most of the time. @type {VectorTable} */
let spare;
const openFile = async () => new Response(encoder);
beforeAll(async () => {
  encoder = await readFile('lib/engine/encoder.wasm');
  spare = await VectorTable.create(openFile);
});

/** Milliseconds: the sequences take five seconds, but a computer that is busy with other things needs several times as long. */
const PATIENCE = 120_000;

/** Random numbers from 0 to 1, the same for the same seed. @param {number} seed */
function randomNumbers(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x100000000;
  };
}

/** @param {ArrayLike<number>} vector @returns {number[]} the same direction, of length one */
function unit(vector) {
  const length = Math.hypot(...Array.from(vector));
  return Array.from(vector, (value) => value / length);
}

const WORDINGS = ['robots', 'gardens', 'music', 'trains', 'cooking', 'harbours', 'visas', 'birds', 'chess', 'storms'];
const SITES = ['x.com', 'linkedin.com', 'news.ycombinator.com', 'blog.example.org'];
const PEOPLE = ['Ada Kim', 'ADA KIM', 'Omar Diaz', 'Mei Tanaka', ''];
/** What the person looks at when the lists are compared. */
const CHOICES = [
  {}, { words: 'robots' }, { words: 'kim hacker' }, { topic: 't1' }, { topic: 'none', site: 'x.com' }, { site: 'linkedin.com', favourites: true },
  { author: { name: 'Ada Kim', keys: ['https://x.com/ada'] } }, { author: { name: 'Ada Kim', keys: ['x.com ada kim'] } }, { prompt: 0 }, { prompt: 1, order: 'newest' }, { prompt: 2, words: 'a' }, { prompt: 0, site: 'x.com', topic: 't4' }
];

/** What the worker stores and says, without a worker: every step changes what is stored, then names what has changed. */
class World {
  /** @param {number} seed */
  constructor(seed) {
    const random = randomNumbers(seed);
    this.random = random;
    /** The directions the prompts and the topics have in this world. */
    this.subjects = WORDINGS.map(() => unit(Array.from({ length: DIMENSIONS }, () => random() - 0.5)));
    const weights = Buffer.from(TOPIC_LAYER.weights, 'base64');
    this.topics = TOPICS.map((_, i) => unit(new Int8Array(weights.buffer, weights.byteOffset + i * DIMENSIONS, DIMENSIONS)));
    this.posts = new Map();
    this.settings = defaultSettings();
    this.readings = {};
    this.lastRow = 0;
    /** Posts that were removed and can be brought back, the last ones at the end. @type {object[][]} */
    this.removed = [];
    /** @type {((message: object, sender: object) => void)[]} */
    this.listeners = [];
  }

  /** @param {number} most @returns {number} a whole number below it */
  below(most) {
    return Math.floor(this.random() * most);
  }

  /** @template T @param {readonly T[]} values @returns {T} */
  one(values) {
    return values[this.below(values.length)];
  }

  /** @param {number} most @returns {number[]} rows of some posts, none twice */
  someRows(most) {
    const rows = [...this.posts.keys()];
    return [...new Set(Array.from({ length: Math.min(most, rows.length) }, () => this.one(rows)))];
  }

  /** @param {object} message */
  tell(message) {
    for (const listener of this.listeners) listener({ type: MESSAGE.CHANGED, ...message }, { id: 'scrollcollector' });
  }

  /** Close to one or two of the wordings, often to one the person has a prompt for, and to a topic. */
  vector() {
    const wanted = this.random() < 0.6 ? this.one(this.settings.prompts)?.text : undefined;
    const parts = [wanted ? this.subjects[WORDINGS.indexOf(wanted)] : this.one(this.subjects), this.one(this.subjects)];
    const closeness = 0.5 + 0.35 * this.random();
    const rest = this.random() < 0.7 ? this.one(this.topics) : unit(Array.from({ length: DIMENSIONS }, () => this.random() - 0.5));
    const mixed = unit(parts[0].map((value, i) => closeness * value + (this.random() < 0.3 ? 0.5 * parts[1][i] : 0) + Math.sqrt(1 - closeness * closeness) * rest[i]));
    return Int8Array.from(mixed, (value) => Math.max(-127, Math.min(127, Math.round(value * VECTOR_SCALE))));
  }

  /** Often the same moment: posts arrive in groups, and then the row decides which one is newer. */
  moment() {
    return 1_000_000 + this.below(8) * 1000;
  }

  /** @param {number} count @returns {number[]} rows of new posts */
  store(count) {
    return Array.from({ length: count }, () => {
      const row = ++this.lastRow;
      const [site, author] = [this.one(SITES), this.one(PEOPLE)];
      const isRead = this.random() < 0.85;
      this.posts.set(row, {
        row, key: `u:${row}`, contentKey: `c${row}`, site, url: `https://${site}/${row}`, author, authorUrl: this.random() < 0.6 ? `https://${site}/${this.one(['ada', 'omar', 'mei'])}` : '',
        text: `${this.one(WORDINGS)} and ${this.one(WORDINGS)} ${row}`, at: this.moment(), ad: false, collected: this.random() < 0.7, favourite: this.random() < 0.1,
        kept: this.random() < 0.1, topic: this.random() < 0.15 ? this.one(TOPICS).id : null, familiar: this.random() < 0.8, answers: {}, vector: isRead ? this.vector() : null
      });
      return row;
    });
  }

  /** @param {number[]} rows @param {(post: any) => object} change */
  change(rows, change) {
    for (const row of rows) this.posts.set(row, { ...this.posts.get(row), ...change(this.posts.get(row)) });
    this.tell({ rows });
  }

  /** @param {number[]} rows */
  take(rows) {
    this.removed.push(rows.map((row) => this.posts.get(row)));
    for (const row of rows) this.posts.delete(row);
  }

  /** @param {import('../lib/settings/changes.js').Change} change */
  set(change) {
    try {
      this.settings = applyChange(this.settings, change);
    } catch (error) {
      if (!(error instanceof RefusedChange)) throw error;
    }
    this.tell({ settings: true });
  }

  /** The model reads the prompts it has not read yet. */
  readPrompts() {
    this.readings = Object.fromEntries(this.settings.prompts.map(({ text }) => [fingerprint(text), this.readingOf(text)]));
    this.tell({ settings: true });
  }

  /** @param {string} text */
  readingOf(text) {
    const at = WORDINGS.indexOf(text);
    return { vector: Int8Array.from(this.subjects[at], (value) => Math.round(value * VECTOR_SCALE)), familiar: at % 4 !== 3 };
  }

  prompt() {
    return this.one(this.settings.prompts)?.id ?? 'none';
  }
}

/** Everything that can happen, and how often. @type {[number, string, (now: World) => unknown][]} */
const STEPS = [
  [6, 'posts arrive', (now) => now.tell({ rows: now.store(1 + now.below(8)) })],
  [3, 'the model reads the posts it has not read', (now) => now.change([...now.posts.values()].filter(({ vector }) => !vector).map(({ row }) => row), () => ({ vector: now.vector() }))],
  [4, 'a post is marked', (now) => now.change(now.someRows(1), ({ favourite, kept }) => now.one([{ favourite: !favourite }, { kept: !kept }, { topic: now.one([null, 't1', 't4', 't7']) }]))],
  [4, 'second opinions arrive', (now) => now.change(now.someRows(6), ({ answers }) => ({ answers: now.random() < 0.1 ? {} : { ...answers, [fingerprint(now.one(WORDINGS))]: { probability: now.random(), by: 'browser', at: 1 } } }))],
  [2, 'a post is seen again, with other facts', (now) => now.change(now.someRows(2), () => ({ author: now.one(PEOPLE), authorUrl: now.one(['', 'https://x.com/ada', 'https://x.com/other']), text: `${now.one(WORDINGS)} again`, collected: now.random() < 0.8 }))],
  [1, 'a post is dated differently', (now) => now.change(now.someRows(2), () => ({ at: now.moment() }))],
  [4, 'a post is removed', (now) => { const rows = now.someRows(1); now.take(rows); now.tell({ removed: rows }); }],
  [1, 'many posts are removed', (now) => { const rows = now.someRows(1 + now.below(now.posts.size + 1)); now.take(rows); now.tell({ removed: rows }); }],
  [4, 'a removal is undone', (now) => { const posts = now.removed.pop() ?? []; for (const post of posts) now.posts.set(post.row, post); now.tell({ rows: posts.map(({ row }) => row) }); }],
  [2, 'the worker tidies', (now) => {
    const [gone, rows] = [now.someRows(3), now.someRows(5)];
    now.take(gone);
    const left = rows.filter((row) => now.posts.has(row));
    for (const row of left) now.posts.get(row).collected = true;
    now.tell({ rows: left, removed: gone });
  }],
  [2, 'a post is stored and removed at once', (now) => { const [row] = now.store(1); now.posts.delete(row); now.tell({ rows: [row] }); now.tell({ removed: [row] }); }],
  [6, 'a prompt is added', (now) => { now.set({ type: 'add-prompt', prompt: { id: `p${now.below(1000)}`, text: now.one(WORDINGS), collects: now.random() < 0.7 }, at: now.below(3) }); if (now.random() < 0.8) now.readPrompts(); }],
  [2, 'the model reads the prompts', (now) => now.readPrompts()],
  [3, 'a prompt is reworded', (now) => { now.set({ type: 'edit-prompt', id: now.prompt(), text: now.one(WORDINGS) }); if (now.random() < 0.8) now.readPrompts(); }],
  [3, 'a prompt is switched', (now) => now.set({ type: 'edit-prompt', id: now.prompt(), ...now.one([{ enabled: false }, { enabled: true }, { collects: false }, { collects: true }]) })],
  [2, 'a prompt is moved', (now) => now.set({ type: 'move-prompt', id: now.prompt(), to: now.below(4) })],
  [2, 'a prompt is removed', (now) => now.set({ type: 'remove-prompt', id: now.prompt() })],
  [3, 'another strictness is chosen', (now) => now.set({ type: 'set', name: 'strictness', value: now.one(['fewer', 'balanced', 'more']) })],
  [3, 'something is ignored', (now) => now.set({ type: 'ignore', ...now.one([{ list: 'words', value: now.one(WORDINGS) }, { list: 'authors', value: 'Ada Kim' }, { list: 'sites', value: now.one(SITES) }, { list: 'topics', value: now.one(['t1', 't4']) }]) })],
  [3, 'something is ignored no longer', (now) => { const list = now.one(['words', 'authors', 'sites', 'topics']); for (const value of now.settings.ignored[list].slice()) now.set({ type: 'stop-ignoring', list, value }); }],
  [2, 'a topic is hidden or shown', (now) => now.set({ type: 'show-topic', topic: now.one(['t1', 't2', 't4', 't7']), shown: now.random() < 0.5 })],
  [1, 'another setting changes', (now) => now.set({ type: 'set', name: 'theme', value: now.one(['light', 'dark']) })],
  [0.5, 'everything is erased', (now) => { now.posts.clear(); now.removed = []; now.tell({ everything: true }); }],
  [0.5, 'another model reads everything', (now) => { for (const post of now.posts.values()) if (post.vector) Object.assign(post, { vector: now.vector() }); now.tell({ everything: true }); }],
  [0.5, 'posts are brought over from a file', (now) => now.tell({ rows: now.store(60) })]
];
const ALL_WEIGHTS = STEPS.reduce((sum, [weight]) => sum + weight, 0);

/** @param {World} now @returns {string} what happened */
function happen(now) {
  let place = now.random() * ALL_WEIGHTS;
  const [, name, step] = STEPS.find(([weight]) => (place -= weight) < 0) ?? STEPS[0];
  step(now);
  return name;
}

/** A panel on what is stored now. @param {World} now @param {{ follows?: boolean }} [how] */
async function openPanel(now, { follows = false } = {}) {
  world.current = now;
  if (!follows) {
    spare.length = 0;
    vi.spyOn(VectorTable, 'create').mockResolvedValueOnce(spare);
  }
  const browser = {
    runtime: { id: 'scrollcollector', onMessage: { addListener: (listener) => { if (follows) now.listeners.push(listener); } }, sendMessage: async () => ({ ok: false }) },
    storage: { local: { get: async () => ({ [SETTINGS_KEY]: structuredClone(now.settings) }) } }
  };
  const store = new Store({ browser: /** @type {any} */ (browser), openFile });
  await store.open();
  expect(store.state).toBe('open');
  return store;
}

/** Everything that was worked out, by row instead of by position, and what is listed for many choices. @param {Store['study']} study */
function knownBy(study) {
  const { posts, prompts, judged, topics, places, authors, newestFirst } = study;
  const order = posts.map((_, i) => i).sort((one, other) => posts[one].row - posts[other].row);
  const byRow = (values) => order.map((position) => values[position]);
  const rows = (positions) => positions.map((position) => posts[position]?.row);
  return {
    posts: byRow(posts), prompts, topics: byRow(topics), places: byRow(places), authors: byRow(authors), newestFirst: rows(newestFirst),
    judged: [...judged].map(([id, { strengths, bands }]) => [id, byRow(strengths), byRow(bands)]),
    finds: [...countFinds(study)],
    views: CHOICES.filter(({ prompt = 0 }) => prompt < prompts.length || (prompt === 0 && !prompts.length)).map(({ prompt, ...choices }) => {
      const view = arrange(study, { ...NO_CHOICES, ...choices, prompt: prompts[prompt]?.id ?? null });
      return { choices: { ...choices, prompt }, ...view, list: rows(view.list), possible: rows(view.possible), earlier: rows(view.earlier), prompts: [...view.prompts], possiblePrompts: [...view.possiblePrompts] };
    })
  };
}

/** What a study lists without a prompt, with the posts themselves. @param {Store['study']} study */
function listedIn(study) {
  const { list, possible, earlier, topics, sites, authors } = arrange(study, NO_CHOICES);
  return JSON.stringify([[list, possible, earlier].map((positions) => positions.map((position) => study.posts[position])), topics, sites, authors]);
}

/** @param {object} one @param {object} other @param {string} when */
function expectSame(one, other, when) {
  // Text is compared much faster than objects; the objects say what is different.
  if (JSON.stringify(one) !== JSON.stringify(other)) expect(one, when).toEqual(other);
}

/** The panel that has followed everything, against one that is opened now. @param {Store} store @param {World} now @param {string} when */
async function expectToKeepUp(store, now, when) {
  await store.last;
  const opened = await openPanel(now);
  expect(store.settings, when).toEqual(opened.settings);
  expectSame(knownBy(store.study), knownBy(opened.study), when);
}

/** What somebody can ask before they do it. @param {World} now @returns {import('../lib/settings/changes.js').Change} */
const idea = (now) => now.one([
  { type: 'add-prompt', prompt: { id: 'new', text: now.one(WORDINGS) } },
  { type: 'edit-prompt', id: now.prompt(), text: now.one(WORDINGS), enabled: true },
  { type: 'set', name: 'strictness', value: now.one(['fewer', 'balanced', 'more']) },
  { type: 'remove-prompt', id: now.prompt() },
  { type: 'ignore', list: 'words', value: now.one(WORDINGS) }
]);

/**
 * What the panel says about a change nobody has made has to come true when it is made, and must not change what the panel knows.
 * @param {Store} store @param {World} now @param {string} when
 */
async function expectToForesee(store, now, when) {
  const change = idea(now);
  const { settings, readings } = now;
  try {
    now.settings = applyChange(settings, change);
  } catch {
    return; // refused, as it would be by the worker
  }
  const known = JSON.stringify(knownBy(store.study));
  const words = Object.fromEntries(WORDINGS.map((text) => [fingerprint(text), now.readingOf(text)]));
  now.readings = { ...readings, ...words };
  const said = studyAfter(store, change, words);
  expectSame(knownBy(said), knownBy((await openPanel(now)).study), `${when}; and if ${JSON.stringify(change)}`);
  Object.assign(now, { settings, readings });
  expect(JSON.stringify(knownBy(store.study)) === known, `${when}; after a thought about ${JSON.stringify(change)}`).toBe(true);
}

describe('whatever happens, the panel knows what a panel knows that is opened now', () => {
  it('in long random sequences', { timeout: PATIENCE }, async () => {
    const played = new Set();
    const most = { posts: 0, prompts: 0, matches: 0, possible: 0, ignored: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const now = new World(seed);
      now.store(40);
      const store = await openPanel(now, { follows: true });
      for (let step = 1; step <= 80; step++) {
        const before = store.study;
        const listed = listedIn(before);
        const happened = [];
        for (let left = now.random() < 0.3 ? 1 + now.below(6) : 1; left > 0; left--) {
          happened.push(happen(now));
          // The next message may arrive while this one is taken in, and the screen may be drawn at any moment.
          for (let i = now.below(4); i > 0; i--) await undefined;
          if (now.random() < 0.2) store.view.list.at(0);
        }
        const when = `seed ${seed}, step ${step}: ${happened.join(', ')}`;
        happened.forEach((name) => played.add(name));
        await expectToKeepUp(store, now, when);
        if (step % 4 === 0) await expectToForesee(store, now, when);
        expect(listedIn(before) === listed, `${when}: who still has the last study sees the posts that were there then`).toBe(true);

        const finds = [...countFinds(store.study)];
        for (const [id, { matches, possible }] of finds) {
          const { list, possible: offered } = listOf(store.study, id);
          expect([matches, possible], when).toEqual([list.length, offered.length]);
        }
        const numbers = { posts: store.posts.length, prompts: finds.length, matches: Math.max(0, ...finds.map(([, { matches }]) => matches)), possible: Math.max(0, ...finds.map(([, { possible }]) => possible)), ignored: store.study.places.filter((place) => place === IGNORED).length };
        for (const [what, number] of Object.entries(numbers)) most[what] = Math.max(most[what], number);
      }
    }
    expect([...played].sort()).toEqual(STEPS.map(([, name]) => name).sort());
    // Otherwise the sequences would prove nothing.
    expect(most.posts).toBeGreaterThan(100);
    expect(most.prompts).toBeGreaterThan(4);
    for (const what of ['matches', 'possible', 'ignored']) expect(most[what], what).toBeGreaterThan(20);
  });

  it('with thousands of posts, also when most of them go and come back at once', async () => {
    const now = new World(7);
    now.store(3000);
    for (const text of WORDINGS.slice(0, 5)) now.set({ type: 'add-prompt', prompt: { id: text, text } });
    now.readPrompts();
    const store = await openPanel(now, { follows: true });
    expect(listOf(store.study).all).toBeGreaterThan(300);

    const rows = [...now.posts.keys()].filter((row) => row % 10 !== 3);
    now.take(rows);
    now.tell({ removed: rows });
    await expectToKeepUp(store, now, 'most are removed');
    now.tell({ rows: now.store(1) });
    await expectToKeepUp(store, now, 'one arrives');
    for (const post of now.removed.at(-1) ?? []) now.posts.set(post.row, post);
    now.tell({ rows });
    await expectToKeepUp(store, now, 'they come back');
    now.set({ type: 'set', name: 'strictness', value: 'more' });
    await expectToKeepUp(store, now, 'another strictness');
  });
});
