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

/** @param {import('./cloud.js').Connection} connection @returns {import('./opinion.js').Service} */
export function createOpenAI(connection) {
  const service = { ...connection, name: 'OpenAI' };
  /** One word needs no reasoning, which would only take time and cost money. */
  let reasoning = /** @type {{ effort: string }|undefined} */ ({ effort: 'none' });

  /** @param {import('./opinion.js').Question} question @param {AbortSignal} signal */
  const request = (question, signal) => send(service, '/responses', {
    model: service.model,
    instructions: INSTRUCTIONS,
    input: wordsOf(question),
    reasoning,
    text: { format: FORMAT },
    max_output_tokens: MOST_TOKENS,
    store: false // otherwise OpenAI keeps question and answer for a month
  }, signal);

  return {
    async ask(question, { signal }) {
      let reply = await request(question, signal);
      if (reply.status === 400 && String(reply.content?.error?.param).startsWith('reasoning')) {
        reasoning = undefined; // this model has no such choice
        reply = await request(question, signal);
      }
      if (reply.status !== 200) throw refusalOf(service, reply);
      const message = [reply.content?.output].flat().find((item) => item?.type === 'message');
      return probabilityOf(service.name, message?.content?.[0]?.text);
    }
  };
}
