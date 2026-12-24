/**
 * OpenAI's Responses API, one request per question (https://developers.openai.com/api/docs/guides/text). Other servers
 * that speak it work too, also one on this computer.
 */
import { refusalOf, send } from './cloud.js';
import { INSTRUCTIONS, probabilityOf, WORDS, wordsOf } from './opinion.js';

/** Much more than one word needs; only a model that cannot be kept from reasoning gets near it. */
const MOST_TOKENS = 1000;
const FORMAT = {
  type: 'json_schema',
  name: 'opinion',
  strict: true,
  schema: { type: 'object', properties: { answer: { type: 'string', enum: WORDS } }, required: ['answer'], additionalProperties: false }
};

/** Models that refuse to be told how much they reason, each with its address. Otherwise every post would be sent twice. */
const cannotChoose = new Set();

/** @param {import('./cloud.js').Connection} connection @returns {import('./opinion.js').Service} */
export function createOpenAI(connection) {
  const service = { ...connection, name: 'OpenAI' };
  const place = `${service.address} ${service.model}`;

  /** @param {import('./opinion.js').Question} question @param {AbortSignal} signal */
  const request = (question, signal) => send(service, '/responses', {
    model: service.model,
    instructions: INSTRUCTIONS,
    input: wordsOf(question),
    // One word needs no reasoning, which would only take time and cost money.
    reasoning: cannotChoose.has(place) ? undefined : { effort: 'none' },
    text: { format: FORMAT },
    max_output_tokens: MOST_TOKENS,
    store: false // otherwise OpenAI keeps question and answer for a month
  }, signal);

  return {
    async ask(question, { signal }) {
      let reply = await request(question, signal);
      if (reply.status === 400 && String(reply.content?.error?.param).startsWith('reasoning')) {
        cannotChoose.add(place);
        reply = await request(question, signal);
      }
      if (reply.status !== 200) throw refusalOf(service, reply);
      // A model may say something before it answers, in a message of its own or in the same one.
      const parts = [reply.content?.output].flat().flatMap((item) => (item?.type === 'message' ? item.content : []));
      return probabilityOf(service.name, ...parts.map((part) => part?.text));
    }
  };
}
