/**
 * Second opinions about possible matches, asked one at a time after the posts were stored. Nobody waits for them.
 * Which questions are open follows from the facts (lib/opinions/questions.js).
 *
 * The browser's own model runs on this computer. It is asked about everything that is stored, and after a start it goes
 * on where it stopped. A cloud service gets the text and costs money: it is only ever asked about posts that were new
 * under the present settings, and it never steps in for the browser's model.
 */
import { NOTE, readNewestFirst, readNote, readPosts } from '../lib/collection/database.js';
import { BAND, bestBand } from '../lib/matching/matching.js';
import { MESSAGE } from '../lib/messages.js';
import { browserModelState, createBrowserModel } from '../lib/opinions/browser.js';
import { createJev } from '../lib/opinions/jev.js';
import { createOpenAI } from '../lib/opinions/openai.js';
import { FOREVER, NOT_SURE, OpinionError, originOf, pauseAfter, TEST_QUESTION } from '../lib/opinions/opinion.js';
import { isOpen, joined, MOST_OPEN, openQuestions, questionFor } from '../lib/opinions/questions.js';
import { describeKeys, readKey, writeKey } from '../lib/settings/secrets.js';
import { CLOUD_PROVIDERS } from '../lib/settings/settings.js';
import { Refusal } from './router.js';

/** @typedef {import('../lib/collection/database.js').Post} Post */
/** @typedef {import('../lib/matching/matching.js').ReadPrompt} ReadPrompt */
/** @typedef {import('../lib/messages.js').Status} Status */
/** @typedef {import('../lib/opinions/opinion.js').Service} Service */
/** @typedef {import('../lib/opinions/questions.js').OpenQuestion} OpenQuestion */
/** @typedef {import('../lib/opinions/questions.js').Provider} Provider */

/**
 * The questions for one service. Whatever changes who is asked, or whether anybody is, ends the round, and the next one
 * begins with nothing: what was meant for one service can never reach another.
 * @typedef {object} Round
 * @property {Provider} provider
 * @property {AbortController} ending
 * @property {Map<string, OpenQuestion>} questions   the next one first
 * @property {boolean} isAsking
 * @property {{ row: number, stopping: AbortController }|undefined} underWay
 */

/** All in milliseconds. At most 30 cloud questions a minute. */
const BETWEEN_CLOUD_QUESTIONS = 2000;
/** A pause up to this long is waited for. After a longer one the next post, or the next start, goes on. */
const LONGEST_WAIT = 2 * 60_000;

/** In chrome.storage.session: a worker that starts again must not try in vain what failed a moment ago. */
const FAILURE_KEY = 'opinionFailure';

/** Why a service cannot be tried out yet. @type {Record<string, string>} */
const BEFORE_A_TEST = {
  unsupported: "Chrome's built-in model is not available in this browser or on this computer.",
  downloadable: 'Chrome has not downloaded its model yet. Start the download first.',
  downloading: 'Chrome is still downloading its model. Test it when that is done.',
  'no-key': 'Enter a key first.',
  'no-access': 'Allow Chrome to contact this service first.',
  paused: 'No question is left for today. Allow more a day, or test it tomorrow.'
};

/** @param {import('./app.js').App} app */
export function createOpinions(app) {
  const { browser, fetch, LanguageModel } = app.environment;
  /** @type {Round|undefined} none before the first question, and after everything was stopped */
  let current;
  /** Posts that were not there before, since the person changed something last. A page may complete them later. */
  let fresh = { settings: app.settings, rows: /** @type {Set<number>} */ (new Set()) };
  let lastSearch = 0;
  /** Aborted when the person changes who is asked, or how: a test of before says nothing about it. */
  let setup = new AbortController();
  /** Cloud questions of one day. */
  let use = { day: '', count: 0 };
  /** When the last cloud question was sent. */
  let lastSent = 0;
  /** Set as long as the last question failed. `error` is a sentence for the person. @type {{ error: string, inARow: number, until: number }|undefined} */
  let failure;
  /** @type {Promise<void>|undefined} */
  let recalled;
  let lastLook = 0;

  /** What the worker knew before Chrome stopped it. */
  function recall() {
    recalled ??= (async () => {
      use = (await readNote(app.database, NOTE.CLOUD_USE)) ?? use;
      failure = /** @type {any} */ ((await browser.storage.session.get(FAILURE_KEY))[FAILURE_KEY]);
    })();
    return recalled;
  }

  function usedToday() {
    const day = new Date().toLocaleDateString('sv-SE'); // 2026-12-24, in the person's own time zone
    if (use.day !== day) use = { day, count: 0 };
    return use.count;
  }

  /** Before it is sent, so that a question the worker does not live to see answered counts too. */
  async function countQuestion() {
    use = { ...use, count: use.count + 1 };
    app.status.set({ cloud: { ...app.status.current.cloud, usedToday: use.count } });
    await app.collection.setNote(NOTE.CLOUD_USE, use);
    lastSent = Date.now();
  }

  /** A cloud service that was chosen is the only one that is asked. @returns {Provider} */
  function whoIsAsked() {
    const { cloud } = app.settings.secondOpinion;
    return cloud === 'none' ? 'browser' : cloud;
  }

  /** @param {Exclude<Provider, 'browser'>} provider */
  async function cloudState(provider) {
    const { perDay, [provider]: { address } } = app.settings.secondOpinion;
    if (!(await readKey(browser.storage.local, provider))) return 'no-key';
    if (!(await browser.permissions.contains({ origins: [originOf(address)] }))) return 'no-access';
    return usedToday() < perDay ? 'ready' : 'paused';
  }

  /** Looks at everything that decides whether somebody can be asked. @returns {Promise<boolean>} whether that is so */
  async function updateStatus() {
    const look = ++lastLook;
    await recall();
    const { cloud: provider, browser: isWanted } = app.settings.secondOpinion;
    const looking = browserModelState(LanguageModel).then((model) => /** @type {Status['browser']} */ ({ state: model !== 'unsupported' && !isWanted ? 'off' : model, error: '' }));
    const cloud = /** @type {Status['cloud']} */ ({ state: provider === 'none' ? 'off' : await cloudState(provider), provider, error: '', usedToday: usedToday() });
    // Chrome may take seconds to say how its model is. A question to a cloud service does not wait for that.
    const model = provider === 'none' ? await looking : undefined;
    const asked = model ?? cloud;
    const isReady = asked.state === 'ready';
    if (isReady && failure) Object.assign(asked, { state: 'failed', error: failure.error });

    if (look === lastLook) { // one that began earlier can end later, and knows less
      const hasArrived = model && isReady && ['downloadable', 'downloading'].includes(app.status.current.browser.state);
      app.status.set(model ? { browser: model, cloud } : { cloud });
      showWaiting();
      if (hasArrived) app.inBackground(resume());
    }
    if (!model) {
      app.inBackground(looking.then((browser) => {
        if (look === lastLook) app.status.set({ browser });
      }));
    }
    return isReady;
  }

  /** Open questions count as waiting only while somebody is there to answer them. */
  function showWaiting() {
    const { browser: model, cloud } = app.status.current;
    const { state } = whoIsAsked() === 'browser' ? model : cloud;
    app.status.set({ waiting: current && state === 'ready' ? current.questions.size : 0 });
  }

  /** @param {OpinionError} error */
  async function noteFailure(error) {
    const inARow = (failure?.inARow ?? 0) + 1;
    const pause = pauseAfter(error, inARow);
    const isTriedAgain = pause > 0 && pause < FOREVER;
    failure = { error: isTriedAgain ? `${error.message} It is tried again later.` : error.message, inARow, until: Date.now() + pause * 1000 };
    await browser.storage.session.set({ [FAILURE_KEY]: failure });
  }

  async function forgetFailure() {
    await recall(); // a worker that has just started would remember it a moment later
    failure = undefined;
    await browser.storage.session.remove(FAILURE_KEY);
  }

  /** @param {Provider} provider @returns {Promise<Service>} */
  async function connect(provider) {
    if (provider === 'browser') return createBrowserModel(LanguageModel);
    const connection = { ...app.settings.secondOpinion[provider], key: await readKey(browser.storage.local, provider), fetch };
    return provider === 'openai' ? createOpenAI(connection) : createJev(connection);
  }

  const collectingPrompts = async () => (await app.prompts.read()).filter((prompt) => prompt.collects);

  function currentRound() {
    current ??= { provider: whoIsAsked(), ending: new AbortController(), questions: new Map(), isAsking: false, underWay: undefined };
    return current;
  }

  /** Stops the question that is under way and forgets the others. */
  function endRound() {
    current?.ending.abort();
    current = undefined;
    showWaiting();
  }

  /** Puts the open questions about some posts before the others. @param {Round} round @param {number[]} rows */
  async function add(round, rows) {
    const [prompts, posts] = await Promise.all([collectingPrompts(), readPosts(app.database, rows)]);
    round.questions = joined(openQuestions(posts.reverse(), prompts, app.settings.strictness), round.questions);
    showWaiting();
    askAll(round);
  }

  /** Looks for open questions in the whole collection, the newest posts first, until there are enough. @param {Round} round */
  async function search(round) {
    const number = ++lastSearch;
    const prompts = await collectingPrompts();
    round.questions = new Map();
    let found = 0;
    for await (const posts of readNewestFirst(app.database)) {
      if (number !== lastSearch || round.ending.signal.aborted) return;
      const questions = openQuestions(posts, prompts, app.settings.strictness);
      round.questions = joined(round.questions, questions);
      showWaiting();
      askAll(round);
      found += questions.size;
      if (found >= MOST_OPEN) return;
    }
  }

  /** @param {Round} round */
  function askAll(round) {
    if (round.isAsking || !round.questions.size) return;
    round.isAsking = true;
    app.inBackground(app.keepAwake(async () => {
      /** @type {Service|undefined} */
      let service;
      try {
        service = await connect(round.provider);
        let goesOn = true;
        while (goesOn && round.questions.size) goesOn = await askNext(round, service);
      } finally {
        service?.close?.();
        round.isAsking = false;
        await updateStatus();
      }
    }));
  }

  /** @param {Round} round @param {Service} service @returns {Promise<boolean>} whether to go on */
  async function askNext(round, service) {
    const [[name, { row, fingerprint }]] = round.questions;
    const prompt = (await collectingPrompts()).find((candidate) => candidate.fingerprint === fingerprint);
    const [post] = await readPosts(app.database, [row]);
    if (!post || !prompt || app.rules.reasonOf(post) || !isOpen(post, prompt, app.settings.strictness)) {
      round.questions.delete(name);
      return true;
    }

    const isReady = await updateStatus();
    if (round.ending.signal.aborted) return false;
    if (!isReady) {
      round.questions.clear();
      return false;
    }

    const pause = Math.max(failure?.until ?? 0, lastSent + BETWEEN_CLOUD_QUESTIONS) - Date.now();
    if (pause > LONGEST_WAIT) return false;
    if (pause > 0) await sleep(pause, round.ending.signal); // and then look at everything again
    else if (round.questions.has(name) && (await ask(round, service, post, prompt))) round.questions.delete(name);
    return true;
  }

  /** @param {Round} round @param {Service} service @param {Post} post @param {ReadPrompt} prompt @returns {Promise<boolean>} whether this question is done with */
  async function ask(round, service, post, prompt) {
    const stopping = new AbortController();
    const signal = AbortSignal.any([round.ending.signal, stopping.signal]);
    round.underWay = { row: post.row, stopping };
    try {
      if (round.provider !== 'browser') await countQuestion();
      const probability = await service.ask(questionFor(round.provider, post, prompt, app.settings.secondOpinion.sendAuthor), { signal });
      await forgetFailure();
      return await keep(post, prompt, probability, round.provider);
    } catch (error) {
      if (signal.aborted) return false;
      if (!(error instanceof OpinionError)) throw error;
      await noteFailure(error);
      if (error.effect === 'later') return true;
      if (error.effect !== 'skip') return false;
      // The browser's model would find this question open again after every start.
      return round.provider !== 'browser' || (await keep(post, prompt, NOT_SURE, 'browser'));
    } finally {
      round.underWay = undefined;
    }
  }

  /** Stores an answer, unless the post says something else by now. @param {Post} asked @param {ReadPrompt} prompt @param {number} probability @param {Provider} by */
  async function keep(asked, prompt, probability, by) {
    const collecting = await collectingPrompts();
    let isKept = false;
    const rows = await app.collection.change([asked.row], (post) => {
      if (post.text !== asked.text) return {};
      isKept = true;
      const answers = { ...post.answers, [prompt.fingerprint]: { probability, by, at: Date.now() } };
      return { answers, collected: post.collected || bestBand({ ...post, answers }, collecting, app.settings.strictness) === BAND.MATCH };
    });
    if (isKept) app.tell({ type: MESSAGE.CHANGED, rows });
    return isKept;
  }

  /** Goes on with what is open. For a cloud service that is only what consider() has brought. */
  async function resume() {
    if (!app.isReading()) return;
    const round = currentRound();
    if (round.provider !== 'browser') askAll(round);
    else if (await updateStatus()) await search(round);
  }

  /** After a change of who is asked, or how. */
  async function startOver() {
    setup.abort();
    setup = new AbortController();
    endRound();
    await forgetFailure();
    await updateStatus();
    await resume();
  }

  /** Stops what is no longer wanted. @param {any} news */
  function hear({ type, removed, settings, everything }) {
    if (type !== MESSAGE.CHANGED) return;
    if (everything || (settings && !app.isReading())) endRound();
    else if (settings && !current) app.inBackground(resume());
    if (!current || !removed) return;
    for (const [name, { row }] of current.questions) if (removed.includes(row)) current.questions.delete(name);
    if (removed.includes(current.underWay?.row)) current.underWay?.stopping.abort();
    showWaiting();
  }
  // Every part tells the panel when posts are removed, or when the person pauses.
  const { tell } = app;
  app.tell = (message) => {
    hear(message);
    tell(message);
  };

  return {
    /**
     * Posts that were just stored or completed.
     * @param {number[]} rows
     * @param {number[]} added   those of them that were not there before: nothing else ever reaches a cloud service
     */
    consider(rows, added) {
      if (fresh.settings !== app.settings) fresh = { settings: app.settings, rows: new Set() };
      for (const row of added) fresh.rows.add(row);
      if (!app.isReading()) return;
      const round = currentRound();
      app.inBackground(add(round, round.provider === 'browser' ? rows : rows.filter((row) => fresh.rows.has(row))));
    },
    resume,
    settingsChanged: startOver,
    /** Looks again whether somebody can be asked. */
    async refresh() {
      await updateStatus();
    },

    /** @type {Record<string, import('./router.js').Handler>} */
    handlers: {
      async [MESSAGE.SET_KEY]({ provider, value }) {
        await writeKey(browser.storage.local, provider, value).catch((error) => {
          throw new Refusal(error.message);
        });
        const keys = await describeKeys(browser.storage.local);
        app.status.set({ keys });
        if (provider === whoIsAsked()) await startOver();
        return { keys };
      },

      async [MESSAGE.TEST_PROVIDER]({ provider }) {
        await recall();
        const state = CLOUD_PROVIDERS.includes(provider) ? await cloudState(provider) : await browserModelState(LanguageModel);
        if (state !== 'ready') throw new Refusal(BEFORE_A_TEST[state]);
        const { signal } = setup;
        const service = await connect(provider);
        if (provider !== 'browser') await countQuestion();
        const started = performance.now();
        try {
          await service.ask(TEST_QUESTION, { signal });
          const milliseconds = Math.round(performance.now() - started);
          if (provider === whoIsAsked()) {
            await forgetFailure();
            app.inBackground(resume());
          }
          return { milliseconds };
        } catch (error) {
          if (signal.aborted) throw new Refusal('The settings were changed during the test. Test it again.');
          if (!(error instanceof OpinionError)) throw error;
          if (provider === whoIsAsked()) await noteFailure(error);
          throw new Refusal(error.message);
        } finally {
          service.close?.();
          await updateStatus();
        }
      },

      [MESSAGE.BROWSER_MODEL_CHANGED]: async () => {
        await updateStatus();
      }
    }
  };
}

/** @param {number} milliseconds @param {AbortSignal} signal   ends it early */
const sleep = (milliseconds, signal) => new Promise((resolve) => {
  const timer = setTimeout(done, milliseconds);
  signal.addEventListener('abort', done);
  function done() {
    clearTimeout(timer);
    signal.removeEventListener('abort', done);
    resolve(undefined);
  }
});
