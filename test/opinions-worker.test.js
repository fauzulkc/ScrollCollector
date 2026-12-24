import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Collection } from '../lib/collection/collection.js';
import { NOTE, openDatabase, readAllPosts, readNote } from '../lib/collection/database.js';
import { READING } from '../lib/engine/engine.js';
import { fingerprint } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';
import { createApp } from '../worker/app.js';
import { createFakeBrowser, page, send } from './helpers/fake-browser.js';
import { createFakeEngine } from './helpers/fake-engine.js';
import { createMockLanguageModel, jevAnswers, openAIAnswers, silence, startMockService } from './helpers/mock-services.js';

/** Not keys of any service. */
const KEY = 'placeholder-for-a-key';
const OTHER_KEY = 'another-placeholder';
const FEED = page('https://www.linkedin.com/feed/');
const LOCAL = 'http://127.0.0.1/*';

/** @type {Awaited<ReturnType<typeof startMockService>>} */
let mock;
/** Every address the worker wanted to send something to. Only the mock service is really contacted. @type {string[]} */
const sent = [];
const fetchLocally = (address, options) => {
  sent.push(address);
  if (!address.startsWith(mock.address)) throw new TypeError(`A test must not contact ${address}`);
  return fetch(address, options);
};

beforeAll(async () => {
  mock = await startMockService();
  // Chrome has it. Without it the bundled model waits for the clock that some tests stop.
  vi.stubGlobal('scheduler', { postTask: (work) => setImmediate(work) });
});
afterAll(() => mock.close());
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  sent.length = 0;
  mock.requests.length = 0;
  mock.reply = ({ path }) => (path.endsWith('/responses') ? openAIAnswers('yes') : jevAnswers(0.95));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

let number = 0;
const post = (text, more = {}) => ({ key: `li:urn:li:activity:${7000 + ++number}`, url: 'https://www.linkedin.com/feed/update/1/', author: 'Ada Lovelace', authorUrl: '', text, ad: false, image: '', ...more });

/**
 * The worker, on a browser that has allowed the mock service. Give it the browser of an earlier one to see what a worker
 * does that Chrome has stopped and started again. `settles` is false when it asks a model that never answers.
 */
async function startWorker({ model, fake = createFakeBrowser({ allowed: [LOCAL] }), settles = true } = /** @type {{ model?: ReturnType<typeof createMockLanguageModel>, fake?: ReturnType<typeof createFakeBrowser>, settles?: boolean }} */ ({})) {
  const app = createApp({ browser: fake.browser, loadEngine: createFakeEngine().load, fetch: /** @type {any} */ (fetchLocally), LanguageModel: model?.LanguageModel, pause: async () => {} });
  const works = new Set();
  const { inBackground } = app;
  app.inBackground = (work) => {
    works.add(work);
    work.catch(() => {}).finally(() => works.delete(work));
    inBackground(work);
  };
  await app.start();
  const worker = {
    app,
    fake,
    status: app.status.current,
    posts: () => readAllPosts(app.database),
    /** When everything the worker does by itself is done. */
    async idle() {
      while (works.size) await Promise.allSettled(works);
    },
    ask: (type, fields = {}) => send(app, { type, ...fields }),
    change: (change) => send(app, { type: MESSAGE.CHANGE_SETTINGS, change }),
    begin: () => worker.change({ type: 'set', name: 'hasStarted', value: true }),
    addPrompt: (text, more = {}) => worker.change({ type: 'add-prompt', prompt: { id: text, text, ...more } }),
    setUp: (value) => worker.change({ type: 'set-second-opinion', value }),
    /** Chooses a cloud service that lives at the mock's address. */
    choose: (cloud, more = {}) => worker.setUp({ cloud, [cloud]: { address: cloud === 'openai' ? `${mock.address}/v1` : mock.address, model: 'some-model' }, ...more }),
    enterKey: (provider, value = KEY) => worker.ask(MESSAGE.SET_KEY, { provider, value }),
    /** Posts that a page shows. */
    show: (...posts) => send(app, { type: MESSAGE.POSTS, posts }, FEED)
  };
  if (settles) await worker.idle();
  return worker;
}

/** A worker that collects posts about robots. "nearly robots" is only a possible match. */
async function collecting(options) {
  const worker = await startWorker(options);
  await worker.begin();
  await worker.addPrompt('robots');
  return worker;
}
/** The same with a cloud service that is ready. */
async function collectingWith(cloud, more, options) {
  const worker = await collecting(options);
  await worker.choose(cloud, more);
  await worker.enterKey(cloud);
  await worker.idle();
  expect(worker.status.cloud).toEqual({ state: 'ready', provider: cloud, error: '', usedToday: 0 });
  return worker;
}

const postIn = (question) => JSON.parse(/^Post: (.*)$/m.exec(question)[1]);
const personIn = (question) => JSON.parse(/^The person is looking for: (.*)$/m.exec(question)[1]);
/** The posts a model or a service was asked about. */
const askedAbout = (model) => model.asked.map(({ question }) => postIn(question));
const sentAbout = () => mock.requests.map(({ body }) => (body.input ? postIn(body.input) : body.state.post));

/** Waits without moving a clock that the test has stopped. */
async function until(check) {
  for (let i = 0; i < 5000; i++) {
    if (check()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`It never came to this: ${check}`);
}
/** Long enough for a question to be sent and answered, if there were one. */
async function aMoment() {
  for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
}
const stopTheClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 24, 12) });
/** Moves the stopped clock on until the worker has nothing left to do. @param {{ idle: () => Promise<void> }} worker */
async function letItFinish(worker) {
  let isDone = false;
  const done = worker.idle().then(() => {
    isDone = true;
  });
  while (!isDone) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
  await done;
}

describe('with the settings a person starts with', () => {
  it('nothing is ever sent, even with keys and permissions', async () => {
    const fake = createFakeBrowser({ stored: { secrets: { openai: KEY, jev: KEY } }, allowed: [LOCAL, 'https://api.openai.com/*', 'https://api.typesafe.ai/*'] });
    const worker = await collecting({ fake });
    await worker.show(post('nearly robots'), post('nearly robots again'));
    await worker.idle();
    expect(sent).toEqual([]);
    expect(worker.status).toMatchObject({ browser: { state: 'unsupported' }, cloud: { state: 'off', provider: 'none' }, waiting: 0 });
    expect((await worker.posts()).map(({ collected, answers }) => [collected, answers])).toEqual([[false, {}], [false, {}]]);
  });

  it("Chrome's built-in model is asked as soon as Chrome has it, and never makes Chrome download it", async () => {
    const model = createMockLanguageModel({ state: 'downloadable' });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(worker.status).toMatchObject({ browser: { state: 'downloadable', error: '' }, waiting: 0 });
    expect(model.created).toEqual([]);

    model.state = 'downloading';
    await worker.ask(MESSAGE.BROWSER_MODEL_CHANGED);
    expect(worker.status.browser.state).toBe('downloading');
    model.state = 'available';
    await worker.ask(MESSAGE.BROWSER_MODEL_CHANGED);
    await worker.idle();
    expect(worker.status.browser).toEqual({ state: 'ready', error: '' });
    expect(askedAbout(model)).toEqual(['nearly robots']);
    expect([model.downloads, sent]).toEqual([0, []]);
  });
});

describe('an answer', () => {
  it('decides: yes collects the post, no ends the match, unsure leaves it possible', async () => {
    const answers = { 'nearly robots, yes': 'yes', 'nearly robots, no': 'no', 'nearly robots, unsure': 'unsure' };
    const model = createMockLanguageModel({ answer: (question) => answers[postIn(question)] });
    const worker = await collecting({ model });
    await worker.show(...Object.keys(answers).map((text) => post(text)));
    await worker.idle();
    const robots = fingerprint('robots');
    expect((await worker.posts()).map(({ collected, answers }) => [collected, answers])).toEqual([
      [true, { [robots]: { probability: 0.9, by: 'browser', at: expect.any(Number) } }],
      [false, { [robots]: { probability: 0.1, by: 'browser', at: expect.any(Number) } }],
      [false, { [robots]: { probability: 0.5, by: 'browser', at: expect.any(Number) } }]
    ]);
    const changes = worker.fake.told.filter(({ type }) => type === MESSAGE.CHANGED).slice(-3);
    expect(changes.map(({ rows }) => rows)).toEqual([[3], [2], [1]]);
  });

  it('no takes nothing away that was collected before', async () => {
    const model = createMockLanguageModel({ answer: () => 'no' });
    const worker = await startWorker({ model });
    await worker.begin();
    await worker.show(post('nearly robots'));
    await worker.addPrompt('robots');
    await worker.idle();
    expect((await worker.posts())[0]).toMatchObject({ collected: true, answers: { [fingerprint('robots')]: { probability: 0.1 } } });
  });

  it('is only asked for possible matches of prompts that collect', async () => {
    const model = createMockLanguageModel();
    const worker = await collecting({ model });
    await worker.addPrompt('gardens', { collects: false });
    await worker.addPrompt('music', { enabled: false });
    await worker.show(post('robots'), post('trains'), post('robots and nearly gardens'), post('robots and nearly music'));
    await worker.idle();
    expect(model.asked).toEqual([]);
  });

  it('is about the words of one prompt', async () => {
    const model = createMockLanguageModel({ answer: (question) => (personIn(question) === 'robots' ? 'no' : 'yes') });
    const worker = await collecting({ model });
    await worker.addPrompt('robots that cook');
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(model.asked.map(({ question }) => personIn(question))).toEqual(['robots', 'robots that cook']);
    const [{ collected, answers }] = await worker.posts();
    expect([collected, answers[fingerprint('robots')].probability, answers[fingerprint('robots that cook')].probability]).toEqual([true, 0.1, 0.9]);
  });

  it('is not stored when the text has grown meanwhile; the new text is asked about', async () => {
    let answer = (/** @type {string} */ word) => void word;
    const model = createMockLanguageModel({ answer: () => new Promise((resolve) => { answer = resolve; }) });
    const worker = await collecting({ model });
    const seen = post('nearly robots …');
    await worker.show(seen);
    await until(() => model.asked.length === 1);
    await worker.show({ ...seen, text: 'nearly robots, and now the whole story of them' });
    answer('yes');
    await until(() => model.asked.length === 2);
    expect((await worker.posts())[0]).toMatchObject({ collected: false, answers: {} });
    answer('no');
    await worker.idle();
    expect(askedAbout(model)).toEqual(['nearly robots …', 'nearly robots, and now the whole story of them']);
    expect((await worker.posts())[0].answers[fingerprint('robots')].probability).toBe(0.1);
  });

  it('is waited for one at a time', async () => {
    let underWay = 0;
    let most = 0;
    const model = createMockLanguageModel({
      async answer() {
        most = Math.max(most, ++underWay);
        await new Promise((resolve) => setImmediate(resolve));
        underWay -= 1;
        return 'yes';
      }
    });
    const worker = await collecting({ model });
    await Promise.all([1, 2, 3, 4].map((i) => worker.show(post(`nearly robots ${i}`), post(`nearly robots, ${i} again`))));
    await worker.idle();
    expect([model.asked.length, most, model.open.size]).toEqual([8, 1, 0]);
  });
});

describe("Chrome's built-in model", () => {
  it('takes up the newest 200 of the open questions, newest first', async () => {
    const model = createMockLanguageModel({ state: 'downloadable', answer: () => 'unsure' });
    const worker = await collecting({ model });
    const texts = Array.from({ length: 208 }, (_, i) => `nearly robots ${i + 1}`);
    for (let i = 0; i < texts.length; i += 8) await worker.show(...texts.slice(i, i + 8).map((text) => post(text)));
    model.state = 'available';
    await worker.ask(MESSAGE.BROWSER_MODEL_CHANGED);
    await worker.idle();
    expect(askedAbout(model)).toEqual(texts.slice(-200).reverse());
  });

  it('has no more than 200 questions waiting, however fast the person scrolls', async () => {
    const model = createMockLanguageModel({ answer: silence });
    const worker = await collecting({ model });
    for (let i = 0; i < 26; i++) await worker.show(...Array.from({ length: 8 }, (_, j) => post(`nearly robots ${i} and ${j}`)));
    await aMoment();
    expect(worker.status.waiting).toBe(200);
  });

  it('is asked about posts that come back from a file, unless the file has the answer', async () => {
    const model = createMockLanguageModel();
    const worker = await collecting({ model });
    const saved = { site: 'x.com', at: 1 };
    const answers = { [fingerprint('robots')]: { probability: 0.1, by: 'browser', at: 1 } };
    await worker.ask(MESSAGE.RESTORE_POSTS, { posts: [{ ...saved, key: 'x:1', text: 'nearly robots 1' }, { ...saved, key: 'x:2', text: 'nearly robots 2', answers }] });
    await worker.idle();
    expect(askedAbout(model)).toEqual(['nearly robots 1']);
  });

  it('gets the text as it is, because nothing leaves the computer', async () => {
    const model = createMockLanguageModel();
    const worker = await collecting({ model });
    await worker.setUp({ sendAuthor: true });
    await worker.show(post('nearly robots, mail ada@example.com'));
    await worker.idle();
    expect(model.asked.map(({ question }) => question)).toEqual(['Post: "nearly robots, mail ada@example.com"\nThe person is looking for: "robots"']);
  });

  it('goes on after the worker was stopped, and is asked nothing twice', async () => {
    const model = createMockLanguageModel({ answer: () => (model.asked.length < 3 ? 'unsure' : silence()) });
    const first = await collecting({ model });
    await first.show(...[1, 2, 3, 4, 5].map((i) => post(`nearly robots ${i}`)));
    await until(() => model.asked.length === 3);
    expect(first.status.waiting).toBe(3);

    const next = createMockLanguageModel();
    const second = await startWorker({ model: next, fake: first.fake });
    expect(askedAbout(model)).toEqual(['nearly robots 5', 'nearly robots 4', 'nearly robots 3']);
    expect(askedAbout(next)).toEqual(['nearly robots 3', 'nearly robots 2', 'nearly robots 1']);

    const last = createMockLanguageModel();
    await startWorker({ model: last, fake: second.fake });
    expect(last.asked).toEqual([]);
  });

  it('reads stored posts again for new words of a prompt, but not for words it has answered', async () => {
    const model = createMockLanguageModel({ answer: () => 'unsure' });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots'));
    await worker.idle();
    for (const text of ['robots at work', 'robots', 'Robots ']) {
      await worker.change({ type: 'edit-prompt', id: 'robots', text });
      await worker.idle();
    }
    expect(model.asked.map(({ question }) => personIn(question))).toEqual(['robots', 'robots at work']);
  });

  it('forgets the questions about the words of before', async () => {
    const model = createMockLanguageModel({ answer: silence });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots 1'), post('nearly robots 2'), post('nearly robots 3'));
    await until(() => worker.status.waiting === 3 && model.asked.length === 1);
    await worker.show(post('nearly robots 4'));
    await until(() => worker.status.waiting === 4);
    await worker.change({ type: 'edit-prompt', id: 'robots', text: 'robots at work' });
    await aMoment();
    expect(worker.status.waiting).toBe(4);
  });

  it('keeps Chrome from stopping the worker, but only as long as it is asked', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let answer = () => {};
    const model = createMockLanguageModel({ answer: () => new Promise((resolve) => { answer = () => resolve('no'); }) });
    const worker = await collecting({ model });
    const signOfLife = vi.spyOn(worker.fake.browser.runtime, 'getPlatformInfo');
    await worker.show(post('nearly robots'));
    await until(() => model.asked.length === 1);
    for (let i = 0; i < 4; i++) {
      signOfLife.mockClear();
      vi.advanceTimersByTime(29_000);
      expect(signOfLife).toHaveBeenCalled();
    }
    answer();
    await worker.idle();
    signOfLife.mockClear();
    vi.advanceTimersByTime(60_000);
    expect(signOfLife).not.toHaveBeenCalled();
  });

  it('is not asked when the person has switched it off, and is when they switch it on again', async () => {
    const model = createMockLanguageModel();
    const worker = await collecting({ model });
    await worker.setUp({ browser: false });
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect([model.asked, worker.status.browser.state, worker.status.waiting]).toEqual([[], 'off', 0]);
    await worker.setUp({ browser: true });
    await worker.idle();
    expect([askedAbout(model), worker.status.browser.state]).toEqual([['nearly robots'], 'ready']);
  });

  it('is asked nothing while the person has paused, whatever else they change', async () => {
    const model = createMockLanguageModel({ state: 'downloadable' });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots'));
    await worker.change({ type: 'set', name: 'paused', value: true });
    model.state = 'available';
    await worker.ask(MESSAGE.BROWSER_MODEL_CHANGED);
    await worker.setUp({ sendAuthor: true });
    await worker.ask(MESSAGE.TEST_PROVIDER, { provider: 'browser' });
    worker.app.opinions.consider([1], [1]); // the post was being stored when the person paused
    await worker.idle();
    expect(askedAbout(model)).not.toContain('nearly robots');
    await worker.change({ type: 'set', name: 'paused', value: false });
    await worker.idle();
    expect(askedAbout(model)).toContain('nearly robots');
  });

  it('is asked again after the next start when it only took too long', async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    const model = createMockLanguageModel({ answer: silence });
    const worker = await collecting({ model });
    await worker.idle(); // it still looks for older posts about the new prompt
    await worker.show(post('nearly robots'));
    await until(() => model.asked.length === 1);
    limit.abort(new DOMException('It took too long.', 'TimeoutError'));
    await worker.idle();
    expect(worker.status).toMatchObject({ browser: { state: 'failed', error: expect.stringContaining('did not answer within 15 seconds') }, waiting: 0 });
    expect((await worker.posts())[0].answers).toEqual({});

    model.answer = () => 'yes';
    const next = await startWorker({ model, fake: worker.fake });
    expect((await next.posts())[0]).toMatchObject({ collected: true, answers: { [fingerprint('robots')]: { probability: 0.9 } } });
    expect(next.status.browser).toEqual({ state: 'ready', error: '' });
  });

  it('is asked about the newest posts of a large collection, and nobody reads the others', async () => {
    const database = await openDatabase();
    const old = (i) => ({ key: `x:${i}`, contentKey: `${i}`, site: 'x.com', url: '', author: '', authorUrl: '', text: `nearly robots ${i}`, at: i, ad: false, collected: false, favourite: false, kept: false, topic: null, vector: null, familiar: false, answers: {} });
    const { readPost } = await createFakeEngine().load();
    const collection = new Collection(database);
    await collection.useModel(READING);
    await collection.save(Array.from({ length: 1700 }, (_, i) => ({ ...old(i + 1), ...readPost(`nearly robots ${i + 1}`) })));
    await collection.setNote(NOTE.IMPORTED, { at: 1, posts: 0 });
    await collection.setNote(NOTE.TIDIED, Date.now());
    const model = createMockLanguageModel({ answer: silence });
    const reading = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    const fake = createFakeBrowser({ stored: { settings: { hasStarted: true, prompts: [{ id: 'p', text: 'robots' }] } } });
    const worker = await startWorker({ fake, model, settles: false });
    await until(() => worker.status.waiting === 200 && model.asked.length === 1);
    expect(askedAbout(model)).toEqual(['nearly robots 1700']);
    const ranges = reading.mock.calls.flatMap(([range]) => (range instanceof IDBKeyRange && range.upper - range.lower > 100 ? `${range.lower} to ${range.upper}` : []));
    expect(new Set(ranges)).toEqual(new Set(['1201 to 1700']));
  });

  it('is not asked again about a post it could not judge', async () => {
    const model = createMockLanguageModel({ answer: () => 'perhaps' });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(worker.status.browser).toEqual({ state: 'failed', error: "Chrome's built-in model gave no usable answer. If that happens often, check its settings or switch it off." });
    await startWorker({ model, fake: worker.fake });
    expect(model.asked).toHaveLength(1);
    expect((await worker.posts())[0]).toMatchObject({ collected: false, answers: { [fingerprint('robots')]: { probability: 0.5 } } });
  });
});

describe('a cloud service', () => {
  it.each([
    ['openai', 'without a key', { state: 'no-key' }, async (worker) => worker.choose('openai')],
    ['jev', "without Chrome's permission", { state: 'no-access' }, async (worker) => {
      worker.fake.allowed.length = 0;
      await worker.choose('jev');
      await worker.enterKey('jev');
    }],
    ['openai', 'with a limit of no questions', { state: 'paused' }, async (worker) => {
      await worker.choose('openai', { perDay: 0 });
      await worker.enterKey('openai');
    }],
    ['none', 'that was switched off', { state: 'off' }, async (worker) => {
      await worker.choose('openai');
      await worker.enterKey('openai');
      await worker.setUp({ cloud: 'none' });
    }]
  ])('gets nothing (%s) %s, and the state says so', async (provider, _, state, prepare) => {
    const worker = await collecting();
    await prepare(worker);
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(sent).toEqual([]);
    expect(worker.status).toMatchObject({ cloud: { ...state, provider, error: '', usedToday: 0 }, waiting: 0 });
  });

  it('gets nothing at an address without https that is not on this computer', async () => {
    const worker = await collecting({ fake: createFakeBrowser({ allowed: ['http://example.com/*'] }) });
    await worker.setUp({ cloud: 'openai', openai: { address: 'http://example.com/v1', model: 'some-model' } });
    await worker.enterKey('openai');
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(sent).toEqual([]);
  });

  it("gets the prompt and the post without contacts, and nothing else about the person: OpenAI's request", async () => {
    const worker = await collectingWith('openai');
    const text = 'nearly robots. Write to ada@example.com or call +44 20 7946 0958, 300 places.';
    await worker.show(post(text));
    await worker.idle();
    expect(mock.requests).toHaveLength(1);
    const [{ path, headers, body }] = mock.requests;
    expect([path, headers.authorization]).toEqual(['/v1/responses', `Bearer ${KEY}`]);
    expect(Object.keys(body).sort()).toEqual(['input', 'instructions', 'max_output_tokens', 'model', 'reasoning', 'store', 'text']);
    expect(body).toMatchObject({ model: 'some-model', store: false, input: 'Post: "nearly robots. Write to [e-mail] or call [phone], 300 places."\nThe person is looking for: "robots"' });
    expect((await worker.posts())[0]).toMatchObject({ text, collected: true, answers: { [fingerprint('robots')]: { probability: 0.9, by: 'openai' } } });
  });

  it("gets the prompt and the post without contacts, and nothing else about the person: Jev's request", async () => {
    const worker = await collectingWith('jev');
    await worker.show(post('nearly robots, mail ada@example.com'));
    await worker.idle();
    expect(mock.requests.map(({ path, body }) => [path, body])).toEqual([['/v1/systemone', {
      model: 'some-model',
      state: { post: 'nearly robots, mail [e-mail]' },
      questions: { match: { type: 'noul', instructions: expect.stringMatching(/The reader asked for: "robots"$/), criteria: { true: expect.any(String), false: expect.any(String) } } }
    }]]);
    expect((await worker.posts())[0].answers[fingerprint('robots')]).toMatchObject({ probability: 0.95, by: 'jev' });
  });

  it('learns the author only when the person says so, and no contacts from the name either', async () => {
    const worker = await collectingWith('jev', { sendAuthor: true });
    await worker.show(post('nearly robots', { author: 'Ada Lovelace, ada@example.com' }));
    await worker.idle();
    expect(mock.requests[0].body.state).toEqual({ post: 'nearly robots', author: 'Ada Lovelace, [e-mail]' });
  });

  it('is the only one that is asked, also when it fails', async () => {
    const model = createMockLanguageModel();
    const worker = await collectingWith('openai', {}, { model });
    await worker.enterKey('jev');
    mock.reply = () => ({ status: 401 });
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(sent).toEqual([`${mock.address}/v1/responses`]);
    expect(model.asked).toEqual([]);
    expect(worker.status).toMatchObject({ browser: { state: 'ready' }, cloud: { state: 'failed' }, waiting: 0 });
  });

  it('is not asked a question that has become pointless while it waited, but the one after it', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    const seen = post('nearly robots …');
    await worker.show(post('nearly robots 1'), seen, post('nearly robots 3'));
    await until(() => worker.status.waiting === 2);
    await worker.show({ ...seen, text: 'It is a long story, and all of it is about trains.' });
    await vi.advanceTimersByTimeAsync(2000);
    await worker.idle();
    expect(sentAbout()).toEqual(['nearly robots 3', 'nearly robots 1']);
  });

  it('is not asked for a prompt that was removed while the question waited', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    await worker.addPrompt('gardens');
    await worker.show(post('nearly gardens'), post('nearly robots'));
    await until(() => worker.status.waiting === 1);
    await worker.change({ type: 'remove-prompt', id: 'gardens' });
    await letItFinish(worker);
    expect(sentAbout()).toEqual(['nearly robots']);
    expect(worker.status.waiting).toBe(0);
  });

  it('is asked once Chrome allows it, about the posts that come then', async () => {
    const worker = await collectingWith('jev');
    worker.fake.allowed.length = 0;
    await worker.app.opinions.refresh(); // the person took the permission back
    expect(worker.status.cloud.state).toBe('no-access');
    await worker.show(post('nearly robots 1'));
    await worker.idle();
    worker.fake.allowed.push(LOCAL);
    await worker.app.opinions.refresh();
    expect(worker.status.cloud.state).toBe('ready');
    await worker.show(post('nearly robots 2'));
    await worker.idle();
    expect(sentAbout()).toEqual(['nearly robots 2']);
  });

  it('is in the state of the last change, also when Chrome answers late', async () => {
    const worker = await collectingWith('openai');
    /** @type {((isAllowed: boolean) => void)|undefined} */
    let answer;
    worker.fake.browser.permissions.contains = () => new Promise((resolve) => { answer = resolve; });
    const look = worker.ask(MESSAGE.GET_STATUS); // the person opens the panel
    await until(() => answer);
    await worker.setUp({ cloud: 'none' });
    await until(() => worker.status.cloud.state === 'off');
    answer?.(true);
    await look;
    expect(worker.status.cloud).toMatchObject({ state: 'off', provider: 'none' });
  });

  it('is asked about a new post again when the page shows more of it', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    mock.reply = () => jevAnswers(0.5);
    const seen = post('nearly robots …');
    await worker.show(seen);
    await until(() => mock.requests.length === 1);
    await worker.show({ ...seen, text: 'nearly robots, and now the whole story of them' });
    await vi.advanceTimersByTimeAsync(2000);
    await worker.idle();
    expect(sentAbout()).toEqual(['nearly robots …', 'nearly robots, and now the whole story of them']);
  });

  it('does not wait for Chrome, which may not answer', async () => {
    const model = createMockLanguageModel();
    const worker = await collectingWith('jev', {}, { model });
    /** @type {(state: string) => void} */
    let answer = () => {};
    model.LanguageModel.availability = () => new Promise((resolve) => { answer = resolve; });
    expect((await worker.enterKey('jev', OTHER_KEY)).ok).toBe(true);
    await worker.show(post('nearly robots'));
    await until(() => mock.requests.length === 1);
    answer('downloading');
    await until(() => worker.status.browser.state === 'downloading');
  });

  it('is not told whom a post quotes or whose repository it is, unless the person says so', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    const posts = [
      post('Ada Lovelace/arms Nearly robots with arms, by Ada Lovelace'),
      post('nearly robots (see below)\n\n“They “walk” now” (Grace Hopper (she/her))'),
      post('“nearly robots”', { author: '' })
    ];
    await worker.show(...posts.toReversed());
    await letItFinish(worker);
    expect(sentAbout()).toEqual(['arms Nearly robots with arms, by Ada Lovelace', 'nearly robots (see below)\n\n“They “walk” now”', '“nearly robots”']);
  });

  describe('is never asked about stored posts', () => {
    const more = ', and this is the rest of the story that the page shows now';
    it.each([
      ['after it is chosen', async (worker) => {
        await worker.choose('jev');
        await worker.enterKey('jev');
      }],
      ['after another prompt', async (worker) => worker.addPrompt('robots that cook'), 'jev'],
      ['after a stop of the worker', async () => {}, 'jev', true]
    ])('%s, also not when a page completes them', async (_, prepare, cloud, isStopped) => {
      stopTheClock();
      const before = cloud ? await collectingWith('jev') : await collecting();
      mock.reply = () => jevAnswers(0.5);
      const seen = [post('nearly robots 1'), post('nearly robots 2', { author: '' })];
      await before.show(...seen);
      await letItFinish(before);
      const worker = isStopped ? await startWorker({ fake: before.fake }) : before;
      await prepare(worker);
      await worker.idle();
      expect(worker.status.cloud.state).toBe('ready');
      mock.requests.length = 0;

      await worker.show({ ...seen[0], text: `nearly robots 1${more}` }, { ...seen[1], author: 'Grace Hopper' });
      await worker.idle();
      const [grown, named] = await worker.posts();
      expect([grown.text, named.author]).toEqual([`nearly robots 1${more}`, 'Grace Hopper']);
      expect(sentAbout()).toEqual([]);
    });

    it('when it is chosen, or a prompt is added, changed or switched on', async () => {
      stopTheClock();
      const worker = await collecting();
      await worker.show(post('nearly robots'));
      await worker.choose('openai');
      await worker.enterKey('openai');
      await worker.addPrompt('robots that cook');
      await worker.change({ type: 'edit-prompt', id: 'robots', text: 'robots at work' });
      await worker.change({ type: 'edit-prompt', id: 'robots', enabled: false });
      await worker.change({ type: 'edit-prompt', id: 'robots', enabled: true });
      await worker.idle();
      expect(worker.status.cloud.state).toBe('ready');
      expect(sent).toEqual([]);

      await worker.show(post('nearly robots, a new one'));
      await until(() => worker.status.waiting === 1);
      await vi.advanceTimersByTimeAsync(2000);
      await worker.idle();
      expect(sentAbout()).toEqual(Array(2).fill('nearly robots, a new one')); // there are two prompts
    });

    it('after an import, also not when a page shows an imported post again', async () => {
      const database = await openDatabase();
      const old = { key: 't:old', contentKey: 'old', site: 'linkedin.com', url: '', author: '', authorUrl: '', text: 'nearly robots', at: Date.now() - 24 * 60 * 60_000, ad: false, collected: true, favourite: false, kept: false, topic: null, vector: null, familiar: false, answers: {} };
      await new Collection(database).save([old, { ...old, key: 'li:urn:li:activity:1', contentKey: 'other', text: 'nearly robots too' }]);
      const fake = createFakeBrowser({ allowed: [LOCAL], stored: { secrets: { jev: KEY }, settings: { hasStarted: true, prompts: [{ id: 'p', text: 'robots' }], secondOpinion: { cloud: 'jev', jev: { address: mock.address } } } } });
      const worker = await startWorker({ fake });
      expect((await worker.posts()).every(({ vector }) => vector)).toBe(true);
      expect(worker.status.cloud.state).toBe('ready');
      await worker.ask(MESSAGE.RESTORE_POSTS, { posts: [{ ...old, key: 'x:1', site: 'x.com', text: 'nearly robots as well' }] });
      await worker.show(post('nearly robots too', { key: 'li:urn:li:activity:1' }));
      await worker.idle();
      expect((await worker.posts()).map(({ author }) => author)).toEqual(['', 'Ada Lovelace', '']);
      expect(sent).toEqual([]);

      await worker.show(post('nearly robots, a new one'));
      await worker.idle();
      expect(sentAbout()).toEqual(['nearly robots, a new one']);
    });

    it('after it was switched off or the worker was stopped with questions left', async () => {
      const worker = await collectingWith('openai');
      mock.reply = silence;
      await worker.show(post('nearly robots 1'), post('nearly robots 2'));
      await until(() => mock.requests.length === 1);
      const { fake } = await startWorker({ fake: worker.fake });
      expect(mock.requests).toHaveLength(1);

      await worker.setUp({ cloud: 'none' });
      await worker.idle();
      const again = await startWorker({ fake });
      await again.show(post('nearly robots 3'));
      await again.idle();
      expect(sentAbout()).toEqual(['nearly robots 2']);
    });
  });

  it('is not asked about somebody the person has ignored while the question waited', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    await worker.show(post('nearly robots 1', { author: 'Grace Hopper' }), post('nearly robots 2', { author: 'Grace Hopper' }), post('nearly robots 3'));
    await until(() => worker.status.waiting === 2);
    await worker.change({ type: 'ignore', list: 'authors', value: 'Grace Hopper' });
    await letItFinish(worker);
    expect(sentAbout()).toEqual(['nearly robots 3']);
    expect(worker.status.waiting).toBe(0);
  });

  it('is asked at most as often a day as the person allows, whatever happens to the worker', async () => {
    stopTheClock();
    const worker = await collectingWith('jev', { perDay: 2 });
    await worker.show(...[1, 2, 3].map((i) => post(`nearly robots ${i}`)));
    await until(() => worker.status.waiting === 2);
    await vi.advanceTimersByTimeAsync(2000);
    await until(() => worker.status.cloud.state === 'paused');
    await worker.idle();
    expect(sentAbout()).toEqual(['nearly robots 3', 'nearly robots 2']);
    expect(worker.status).toMatchObject({ cloud: { usedToday: 2, error: '' }, waiting: 0 });
    expect(await readNote(worker.app.database, NOTE.CLOUD_USE)).toEqual({ day: '2026-12-24', count: 2 });

    const next = await startWorker({ fake: worker.fake });
    await next.show(post('nearly robots 4'));
    await next.idle();
    expect([next.status.cloud.state, mock.requests.length]).toEqual(['paused', 2]);
    const justStarted = createApp({ browser: worker.fake.browser, loadEngine: createFakeEngine().load, fetch: /** @type {any} */ (fetchLocally), LanguageModel: undefined });
    justStarted.start();
    expect(await send(justStarted, { type: MESSAGE.TEST_PROVIDER, provider: 'jev' })).toMatchObject({ ok: false });

    vi.setSystemTime(new Date(2026, 11, 25, 8));
    await next.show(post('nearly robots 5'));
    await next.idle();
    expect(sentAbout().slice(2)).toEqual(['nearly robots 5']);
    expect(next.status.cloud).toMatchObject({ state: 'ready', usedToday: 1 });
  });

  it('is asked at most 30 times a minute', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    await worker.show(...[1, 2, 3].map((i) => post(`nearly robots ${i}`)));
    for (const asked of [1, 2]) {
      await until(() => worker.status.waiting === 3 - asked);
      await vi.advanceTimersByTimeAsync(1999);
      await aMoment();
      expect(mock.requests).toHaveLength(asked);
      await vi.advanceTimersByTimeAsync(1);
    }
    await until(() => mock.requests.length === 3);
    await worker.idle();
    expect(worker.status.waiting).toBe(0);
  });
});

describe('when a cloud service fails', () => {
  it('for good, nothing more is sent until the person has changed something', async () => {
    const worker = await collectingWith('openai');
    mock.reply = () => ({ status: 401, body: { error: { message: `Incorrect API key provided: ${KEY}` } } });
    await worker.show(post('nearly robots 1'), post('nearly robots 2'));
    await worker.idle();
    expect(worker.status).toMatchObject({ cloud: { state: 'failed', error: 'OpenAI refused the key. Enter a new one.' }, waiting: 0 });

    const next = await startWorker({ fake: worker.fake });
    await next.show(post('nearly robots 3'));
    await next.idle();
    expect(next.status.cloud).toMatchObject({ state: 'failed', error: 'OpenAI refused the key. Enter a new one.' });
    expect(mock.requests).toHaveLength(1);

    mock.reply = () => openAIAnswers('no');
    await next.enterKey('openai', OTHER_KEY);
    expect(next.status.cloud).toMatchObject({ state: 'ready', error: '' });
    await next.show(post('nearly robots 4'));
    await next.idle();
    expect(mock.requests.slice(1).map(({ headers }) => headers.authorization)).toEqual([`Bearer ${OTHER_KEY}`]);
    expect(JSON.stringify([worker.fake.told, next.fake.told])).not.toContain(KEY);
  });

  it('that is over with a new key, also when saving it has just woken the worker', async () => {
    const worker = await collectingWith('openai');
    mock.reply = () => ({ status: 401 });
    await worker.show(post('nearly robots'));
    await worker.idle();

    // Chrome has looked up the failure, but tells the worker only after it has stored the key.
    const { session, local } = worker.fake.browser.storage;
    const [{ get }, { set }] = [{ ...session }, { ...local }];
    const lookedUp = new Promise((resolve) => {
      session.get = async (name) => {
        const found = await get(name);
        resolve(undefined);
        await aMoment();
        return found;
      };
    });
    local.set = async (items) => {
      await lookedUp;
      await set(items);
    };
    const woken = createApp({ browser: worker.fake.browser, loadEngine: createFakeEngine().load, fetch: /** @type {any} */ (fetchLocally), LanguageModel: undefined });
    woken.start();
    await send(woken, { type: MESSAGE.SET_KEY, provider: 'openai', value: OTHER_KEY });
    expect(woken.status.current.cloud).toMatchObject({ state: 'ready', error: '' });
  });

  it('for reasons of our own, nobody reads that the service did', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const worker = await collectingWith('openai');
    vi.spyOn(worker.app.collection, 'change').mockRejectedValue(new DOMException('The current transaction exceeded its quota limitations.', 'QuotaExceededError'));
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(mock.requests).toHaveLength(1);
    expect(worker.status.cloud).toMatchObject({ state: 'ready', error: '' });
  });

  it('the worker comes to rest, also when Chrome has not downloaded its own model', async () => {
    const model = createMockLanguageModel({ state: 'downloadable' });
    let looks = 0;
    model.LanguageModel.availability = async () => (++looks < 100 ? 'downloadable' : 'unavailable');
    const worker = await collectingWith('openai', {}, { model });
    mock.reply = () => ({ status: 401 });
    await worker.show(post('nearly robots'));
    await worker.idle();
    expect(worker.status).toMatchObject({ browser: { state: 'downloadable' }, cloud: { state: 'failed' } });
  });

  it('to answer in time, the state says so', async () => {
    stopTheClock();
    const worker = await collectingWith('openai');
    const limit = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    mock.reply = silence;
    await worker.show(post('nearly robots'));
    await until(() => mock.requests.length === 1);
    expect(worker.status).toMatchObject({ cloud: { state: 'ready', usedToday: 1 }, waiting: 1 });
    limit.abort();
    await until(() => worker.status.cloud.state === 'failed');
    expect(worker.status).toMatchObject({ cloud: { error: 'OpenAI did not answer within 10 seconds. It is tried again later.' }, waiting: 0 });
  });

  it('for a while, the same question is asked again when the service said', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    mock.reply = () => ({ status: 429, headers: { 'retry-after': '30' } });
    await worker.show(post('nearly robots'));
    await until(() => worker.status.cloud.state === 'failed');
    expect(worker.status).toMatchObject({ cloud: { error: 'Jev asks for a pause, because it got too many questions. It is tried again later.' }, waiting: 0 });
    mock.reply = () => jevAnswers(0.02);
    await vi.advanceTimersByTimeAsync(29_999);
    await aMoment();
    expect(mock.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await worker.idle();
    expect(sentAbout()).toEqual(['nearly robots', 'nearly robots']);
    expect(worker.status.cloud).toMatchObject({ state: 'ready', error: '' });
    expect((await startWorker({ fake: worker.fake })).status.cloud).toMatchObject({ state: 'ready', error: '' });
  });

  it('for longer, the questions wait for the next post', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    mock.reply = () => ({ status: 503, headers: { 'retry-after': '600' } });
    await worker.show(post('nearly robots 1'));
    await worker.idle();
    expect(worker.status.cloud).toMatchObject({ state: 'failed', error: 'Jev has trouble at the moment. It is tried again later.' });
    await vi.advanceTimersByTimeAsync(300_000);
    await worker.show(post('nearly robots 2'));
    await worker.idle();
    expect(mock.requests).toHaveLength(1);

    mock.reply = () => jevAnswers(0.97);
    await vi.advanceTimersByTimeAsync(300_000);
    await worker.show(post('nearly robots 3'));
    for (const left of [2, 1]) {
      await until(() => worker.status.waiting === left);
      await vi.advanceTimersByTimeAsync(2000);
    }
    await worker.idle();
    expect(sentAbout().slice(1)).toEqual(['nearly robots 3', 'nearly robots 2', 'nearly robots 1']);
  });

  it('to give usable answers, the questions are given up, and after three in a row there is a pause', async () => {
    stopTheClock();
    const worker = await collectingWith('jev');
    mock.reply = () => jevAnswers('perhaps');
    await worker.show(...[1, 2, 3, 4].map((i) => post(`nearly robots ${i}`)));
    for (const asked of [1, 2]) {
      await until(() => mock.requests.length === asked && worker.status.cloud.state === 'failed' && worker.status.cloud.usedToday === asked);
      await aMoment();
      await vi.advanceTimersByTimeAsync(2000);
    }
    await worker.idle();
    expect(sentAbout()).toEqual([4, 3, 2].map((i) => `nearly robots ${i}`));
    expect(worker.status.cloud).toMatchObject({ state: 'failed', error: 'Jev gave no usable answer. If that happens often, check its settings or switch it off. It is tried again later.' });
    expect((await worker.posts()).map(({ answers }) => answers)).toEqual([{}, {}, {}, {}]);
  });
});

describe('a question that is under way is stopped', () => {
  it.each([
    ['by erasing everything', (worker) => worker.ask(MESSAGE.ERASE_EVERYTHING)],
    ['by removing the post', (worker) => worker.ask(MESSAGE.REMOVE_POSTS, { rows: [1] })],
    ['by pausing', (worker) => worker.change({ type: 'set', name: 'paused', value: true })],
    ['by choosing another service', (worker) => worker.choose('jev')],
    ['by switching the service off', (worker) => worker.setUp({ cloud: 'none' })],
    ['by removing the key', (worker) => worker.enterKey('openai', '')]
  ])('%s', async (_, stop) => {
    const worker = await collectingWith('openai');
    mock.reply = silence;
    await worker.show(post('nearly robots'));
    await until(() => mock.requests.length === 1);
    expect(worker.status.waiting).toBe(1);
    await stop(worker);
    await until(() => mock.requests[0].isStopped);
    await worker.idle();
    expect(worker.status.waiting).toBe(0);
    expect(mock.requests).toHaveLength(1);
    for (const { answers } of await worker.posts()) expect(answers).toEqual({});
  });

  it.each([
    ['removed', (worker) => worker.ask(MESSAGE.REMOVE_POSTS, { rows: [1] })],
    ['of a person who pauses', (worker) => worker.change({ type: 'set', name: 'paused', value: true })]
  ])('and neither sent nor counted, when the post is %s at the last moment', async (_, stop) => {
    const worker = await collectingWith('openai');
    const looks = [];
    worker.fake.browser.permissions.contains = () => new Promise((resolve) => looks.push(() => resolve(true)));
    await worker.show(post('nearly robots'));
    await until(() => looks.length);
    await stop(worker);
    for (const answer of looks) answer();
    await aMoment();
    expect(sent).toEqual([]);
    expect(await readNote(worker.app.database, NOTE.CLOUD_USE)).toBeUndefined();
  });

  it("the same with Chrome's built-in model, which goes on with the others", async () => {
    const model = createMockLanguageModel({ answer: silence });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots 1'), post('nearly robots 2'), post('nearly robots 3'));
    await until(() => model.asked.length === 1);
    expect(worker.status.waiting).toBe(3);
    model.answer = () => 'yes';
    await worker.ask(MESSAGE.REMOVE_POSTS, { rows: [2, 3] });
    expect(worker.status.waiting).toBe(1);
    await worker.idle();
    expect(askedAbout(model)).toEqual(['nearly robots 3', 'nearly robots 1']);
  });

  it('and goes on after the pause', async () => {
    const model = createMockLanguageModel({ answer: silence });
    const worker = await collecting({ model });
    await worker.show(post('nearly robots'));
    await until(() => model.asked.length === 1);
    await worker.change({ type: 'set', name: 'paused', value: true });
    await worker.idle();
    expect([model.open.size, worker.status.waiting]).toEqual([0, 0]);
    model.answer = () => 'yes';
    await worker.change({ type: 'set', name: 'paused', value: false });
    await worker.idle();
    expect((await worker.posts())[0].collected).toBe(true);
  });
});

describe('a key', () => {
  it('is stored, described by its ending, and removed', async () => {
    const worker = await startWorker();
    expect(await worker.enterKey('openai')).toEqual({ ok: true, keys: { openai: { set: true, ending: '-key' }, jev: { set: false, ending: '' } } });
    expect(worker.status.keys.openai.set).toBe(true);
    expect(worker.fake.local.get('secrets')).toEqual({ openai: KEY });
    await worker.enterKey('openai', '');
    expect(worker.status.keys.openai.set).toBe(false);
  });

  it('that cannot be one is refused with a reason', async () => {
    const worker = await startWorker();
    expect(await worker.enterKey('openai', 'two words')).toEqual({ ok: false, error: 'This does not look like a key.' });
  });
});

describe('trying a service out', () => {
  const test = (worker, provider) => worker.ask(MESSAGE.TEST_PROVIDER, { provider });

  it('asks one invented question and tells how long the answer took', async () => {
    const model = createMockLanguageModel();
    const worker = await collecting({ model });
    await worker.show(post('robots'));
    await worker.choose('openai');
    await worker.enterKey('openai');
    expect(await test(worker, 'openai')).toEqual({ ok: true, milliseconds: expect.any(Number) });
    expect(await test(worker, 'browser')).toEqual({ ok: true, milliseconds: expect.any(Number) });
    expect([...sentAbout(), ...askedAbout(model)]).toEqual(Array(2).fill('Our neighbourhood bakery now sells sourdough croissants on weekends.'));
    expect(mock.requests[0].body.input).not.toContain('robots');
    expect(worker.status.cloud.usedToday).toBe(1);
    expect(model.open.size).toBe(0);
  });

  it('says what is missing', async () => {
    const model = createMockLanguageModel({ state: 'downloadable' });
    const worker = await startWorker({ model });
    expect((await test(worker, 'browser')).error).toBe('Chrome has not downloaded its model yet. Start the download first.');
    model.state = 'unavailable';
    expect((await test(worker, 'browser')).error).toBe("Chrome's built-in model is not available in this browser or on this computer.");
    await worker.choose('jev', { perDay: 0 });
    expect((await test(worker, 'jev')).error).toBe('Enter a key first.');
    await worker.enterKey('jev');
    expect((await test(worker, 'jev')).error).toBe('No question is left for today. Allow more a day, or test it tomorrow.');
    worker.fake.allowed.length = 0;
    expect((await test(worker, 'jev')).error).toBe('Allow Chrome to contact this service first.');
    expect([model.created, sent]).toEqual([[], []]);
  });

  it('shows the same failure as the state, and success ends it', async () => {
    const worker = await collectingWith('openai');
    mock.reply = () => ({ status: 429, body: { error: { code: 'insufficient_quota' } } });
    await worker.show(post('nearly robots'));
    await worker.idle();
    const { error } = worker.status.cloud;
    expect(error).toBe('Your OpenAI account has no credit left, or its limit is reached. Change that at OpenAI, then test it here.');
    expect(await test(worker, 'openai')).toEqual({ ok: false, error });

    stopTheClock();
    mock.reply = () => openAIAnswers('yes');
    expect((await test(worker, 'openai')).ok).toBe(true);
    await until(() => worker.status.waiting === 1);
    expect(worker.status.cloud).toMatchObject({ state: 'ready', error: '' });
    await vi.advanceTimersByTimeAsync(2000);
    await worker.idle();
    expect((await worker.posts())[0].collected).toBe(true);
  });

  it('changes the state of the service that was chosen, and of no other', async () => {
    const worker = await collectingWith('openai');
    await worker.enterKey('jev');
    await worker.setUp({ jev: { address: mock.address, model: 'jev-latest' } });
    mock.reply = () => ({ status: 401 });
    expect(await test(worker, 'jev')).toEqual({ ok: false, error: 'Jev refused the key. Enter a new one.' });
    expect(worker.status.cloud).toMatchObject({ state: 'ready', error: '', usedToday: 1 });
    expect(await test(worker, 'openai')).toEqual({ ok: false, error: 'OpenAI refused the key. Enter a new one.' });
    expect(worker.status.cloud).toMatchObject({ state: 'failed', error: 'OpenAI refused the key. Enter a new one.', usedToday: 2 });
  });

  it('says nothing about a key that was entered meanwhile', async () => {
    const worker = await collectingWith('openai');
    mock.reply = silence;
    const answer = test(worker, 'openai');
    await until(() => mock.requests.length === 1);
    await worker.enterKey('openai', OTHER_KEY);
    expect(await answer).toEqual({ ok: false, error: 'The settings were changed during the test. Test it again.' });
    expect(worker.status.cloud).toMatchObject({ state: 'ready', error: '' });
  });
});
