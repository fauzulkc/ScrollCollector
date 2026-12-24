/**
 * The browser's own language model: Chrome's Prompt API, for extensions since Chrome 138 and in their service workers
 * too (https://developer.chrome.com/docs/ai/prompt-api). It runs on this computer: a question costs time, and nothing
 * is sent anywhere.
 */
import { shorten } from '../text.js';
import { INSTRUCTIONS, OpinionError, probabilityOf, unusableAnswer, WORDS, wordsOf } from './opinion.js';

/** @typedef {import('./opinion.js').Question} Question */

const NAME = "Chrome's built-in model";
const ENGLISH = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
/** Always the likeliest answer. Chrome takes these two only together. */
const STEADY = { temperature: 0, topK: 1 };

/** Milliseconds. */
const LONGEST_LOOK = 10_000;
/** The first time, several gigabytes are read from the disk. */
const LONGEST_LOADING = 120_000;
const LONGEST_ANSWER = 15_000;
/** Characters of a post that are always asked about. */
const SHORTEST = 200;

const STATES = /** @type {const} */ ({ unavailable: 'unsupported', downloadable: 'downloadable', downloading: 'downloading', available: 'ready' });
/** Names of the errors that mean the browser has ended the model, not that it could not answer. */
const ENDED = ['InvalidStateError', 'OperationError'];

/**
 * @param {any} LanguageModel   undefined in a browser that has none
 * @returns {Promise<'unsupported'|'downloadable'|'downloading'|'ready'>}
 */
export async function browserModelState(LanguageModel) {
  if (!LanguageModel) return 'unsupported';
  /** @type {PromiseWithResolvers<keyof typeof STATES>} */
  const { promise: answer, resolve } = Promise.withResolvers();
  // Nothing promises that Chrome answers, and the worker would be kept awake for ever.
  const timer = setTimeout(resolve, LONGEST_LOOK, 'unavailable');
  LanguageModel.availability(ENGLISH).then(resolve, () => resolve('unavailable'));
  const availability = await answer;
  clearTimeout(timer);
  return STATES[availability];
}

/**
 * Has the browser download its model. It only does that in a click, so this has to be the first thing the click does.
 * @param {any} LanguageModel
 * @param {(part: number) => void} onProgress   0 to 1
 * @returns {Promise<void>} when the model can be used
 */
export async function startDownload(LanguageModel, onProgress) {
  try {
    const session = await LanguageModel.create({
      ...ENGLISH,
      monitor: (/** @type {EventTarget} */ monitor) => monitor.addEventListener('downloadprogress', (event) => onProgress(/** @type {ProgressEvent} */ (event).loaded))
    });
    session.destroy();
  } catch (error) {
    if (/** @type {Error} */ (error).name === 'NotAllowedError') throw new OpinionError('Chrome only starts the download right after a click. Please press the button again.', 'stop');
    throw new OpinionError('Chrome could not download its model. It needs 22 GB of free space and a connection without a data limit.', 'stop');
  }
}

/** @param {any} LanguageModel @returns {Required<import('./opinion.js').Service>} */
export function createBrowserModel(LanguageModel) {
  /**
   * Knows the instructions and nothing else. Every question is asked in a copy of its own, so that nothing of one post
   * is left when the next one is judged.
   * @type {any}
   */
  let base;

  function close() {
    base?.destroy();
    base = undefined;
  }

  /** @param {AbortSignal} signal */
  async function copyOfBase(signal) {
    // A session ends with the signal it was created with, so this limit must not go off later.
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), LONGEST_LOADING);
    const limited = AbortSignal.any([signal, limit.signal]);
    try {
      base ??= await createBase(LanguageModel, limited);
      return await base.clone({ signal: limited });
    } catch {
      close();
      signal.throwIfAborted();
      throw new OpinionError(`${NAME} could not be started. Restarting Chrome may help.`, 'wait');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async ask(question, { signal }) {
      const session = await copyOfBase(signal);
      const limit = AbortSignal.timeout(LONGEST_ANSWER);
      try {
        return probabilityOf(NAME, await answerOf(session, question, AbortSignal.any([signal, limit])));
      } catch (error) {
        const hasEnded = ENDED.includes(/** @type {Error} */ (error).name);
        if (signal.aborted || hasEnded) close();
        signal.throwIfAborted();
        if (limit.aborted) throw new OpinionError(`${NAME} did not answer within ${LONGEST_ANSWER / 1000} seconds. If that happens often, this computer is too slow for it: switch it off.`, 'later');
        if (hasEnded) throw new OpinionError(`${NAME} has stopped working. Restarting Chrome may help.`, 'wait');
        throw unusableAnswer(NAME);
      } finally {
        session.destroy();
      }
    },
    close
  };
}

/** @param {any} LanguageModel @param {AbortSignal} signal */
function createBase(LanguageModel, signal) {
  const options = { ...ENGLISH, initialPrompts: [{ role: 'system', content: INSTRUCTIONS }], signal };
  return LanguageModel.create({ ...options, ...STEADY }).catch(() => {
    signal.throwIfAborted();
    return LanguageModel.create(options); // some browsers do not let anybody choose how steady the answers are
  });
}

/**
 * Asks, with half of the post when the question is too long for the model.
 * @param {any} session
 * @param {Question} question
 * @param {AbortSignal} signal
 * @returns {Promise<string>}
 */
async function answerOf(session, question, signal) {
  try {
    return await session.prompt(wordsOf(question), { responseConstraint: { type: 'string', enum: WORDS }, omitResponseConstraintInput: true, signal });
  } catch (error) {
    if (/** @type {Error} */ (error).name !== 'QuotaExceededError' || question.text.length <= SHORTEST) throw error;
    return answerOf(session, { ...question, text: shorten(question.text, question.text.length / 2) }, signal);
  }
}
