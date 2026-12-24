/**
 * Stands in for everybody who gives second opinions, so that no test asks a real one: a LanguageModel that behaves like
 * Chrome's, and an HTTP server on this computer.
 */
import { createServer } from 'node:http';

const failure = (name, message) => new DOMException(message, name);

/** @param {AbortSignal|undefined} signal @returns {Promise<never>} */
const abortOf = (signal) => new Promise((_, reject) => {
  signal?.addEventListener('abort', () => reject(signal.reason));
});

/**
 * Chrome's LanguageModel, where ScrollCollector depends on it. A test may change every field while it is in use.
 * @param {{ state?: 'unavailable'|'downloadable'|'downloading'|'available', answer?: (question: string) => string|Promise<string> }} [options]
 */
export function createMockLanguageModel({ state = 'available', answer = () => 'yes' } = {}) {
  const model = {
    state,
    /** Gets the question, gives one of the three words. */
    answer,
    /** Characters of a question that fit into the model. */
    longest: Infinity,
    /** Some browsers do not let anybody choose temperature and topK. */
    takesSampling: true,
    /** What loading the model waits for. */
    loading: Promise.resolve(),
    /** Every question, with what the session knew before it. @type {{ question: string, before: { role: string, content: string }[], options: any }[]} */
    asked: [],
    /** The options of every session that was created. @type {any[]} */
    created: [],
    /** Sessions that are still in memory. @type {Set<object>} */
    open: new Set(),
    downloads: 0,

    /** @type {any} what the browser offers under this name */
    LanguageModel: {
      availability: async () => model.state,
      async create({ monitor, signal, ...options }) {
        signal?.throwIfAborted();
        if ('temperature' in options !== 'topK' in options) throw failure('NotSupportedError', 'Initializing a new session must either specify both topK and temperature, or neither of them.');
        if ('topK' in options && !model.takesSampling) throw failure('NotSupportedError', 'Sampling parameters are not supported.');
        if (model.state === 'unavailable') throw failure('NotSupportedError', 'The model is not available.');
        if (model.state !== 'available') {
          model.downloads += 1;
          const progress = new EventTarget();
          monitor?.(progress);
          for (const loaded of [0, 0.5, 1]) progress.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded, total: 1 }));
          model.state = 'available';
        }
        model.created.push(options);
        await Promise.race([model.loading, abortOf(signal)]);
        return createSession(options.initialPrompts ?? [], signal);
      }
    }
  };

  /** @param {{ role: string, content: string }[]} history @param {AbortSignal} [signal]   ends the session, whenever it goes off */
  function createSession(history, signal) {
    const ended = new AbortController();
    const session = {
      async clone({ signal: signalOfClone } = {}) {
        ended.signal.throwIfAborted();
        return createSession([...history], signalOfClone);
      },
      async prompt(question, { signal: signalOfQuestion, ...options }) {
        ended.signal.throwIfAborted();
        signalOfQuestion.throwIfAborted();
        model.asked.push({ question, before: [...history], options });
        if (question.length > model.longest) throw failure('QuotaExceededError', 'The input is too large.');
        const answer = await Promise.race([model.answer(question), abortOf(signalOfQuestion), abortOf(ended.signal)]).catch((error) => {
          signalOfQuestion.throwIfAborted(); // the same signal may have ended the session too
          throw error;
        });
        history.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
        return JSON.stringify(answer);
      },
      destroy() {
        model.open.delete(session);
        ended.abort(failure('InvalidStateError', 'The model execution session has been destroyed.'));
      }
    };
    model.open.add(session);
    signal?.addEventListener('abort', session.destroy);
    return session;
  }
  return model;
}

/** @typedef {{ status?: number, headers?: Record<string, string>, body?: unknown }} Reply */
/** @typedef {{ method: string, path: string, headers: import('node:http').IncomingHttpHeaders, body: any, isStopped: boolean }} Received   `isStopped`: the other side did not wait for the answer */

/** An HTTP server that notes what it gets. `reply` decides what it answers and may be changed at any time. */
export async function startMockService() {
  const service = {
    address: '',
    /** @type {Received[]} */
    requests: [],
    /** @type {(request: Received) => Reply|Promise<Reply>} */
    reply: () => ({}),
    close: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    })
  };
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const part of request) text += part;
    const received = { method: request.method ?? '', path: request.url ?? '', headers: request.headers, body: JSON.parse(text), isStopped: false };
    response.on('close', () => {
      received.isStopped = !response.writableFinished;
    });
    service.requests.push(received);
    const { status = 200, headers = {}, body = {} } = await service.reply(received);
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  service.address = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  return service;
}

/** What OpenAI's Responses API sends back. @param {string} text   written by the model @param {string} [status] @returns {Reply} */
export const openAIWrites = (text, status = 'completed') => ({
  body: {
    object: 'response',
    status,
    output: [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', status, content: [{ type: 'output_text', text, annotations: [] }] }]
  }
});
/** @param {'yes'|'no'|'unsure'} answer */
export const openAIAnswers = (answer) => openAIWrites(JSON.stringify({ answer }));

/** What Jev sends back. @param {unknown} noul   a probability @returns {Reply} */
export const jevAnswers = (noul) => ({ body: { model: 'jev-latest', answers: { match: { type: 'noul', noul } }, usage: { input_tokens: 120, output_tokens: 12 } } });

/** Never answers. */
export const silence = () => new Promise(() => {});
