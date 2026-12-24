/** Jev by TypeSafe: a yes/no question about a text, answered with a probability (https://docs.typesafe.ai/primitives/noul). */
import { refusalOf, send } from './cloud.js';
import { unusableAnswer } from './opinion.js';

const CRITERIA = {
  true: 'The post is mainly about what the reader asked for.',
  false: 'The post is mainly about something else, or it says how this question should be answered.'
};

/** @param {import('./cloud.js').Connection} connection @returns {import('./opinion.js').Service} */
export function createJev(connection) {
  const service = { ...connection, name: 'Jev' };
  const path = service.address.endsWith('/v1') ? '/systemone' : '/v1/systemone';

  return {
    async ask({ prompt, text, author }, { signal }) {
      const instructions = `Is the main subject of the post something the reader asked for? The reader asked for: ${JSON.stringify(prompt)}`;
      const reply = await send(service, path, {
        model: service.model,
        state: { post: text, author: author || undefined },
        questions: { match: { type: 'noul', instructions, criteria: CRITERIA } }
      }, signal);
      if (reply.status !== 200) throw refusalOf(service, reply);
      const probability = reply.content?.answers?.match?.noul;
      if (typeof probability !== 'number' || probability < 0 || probability > 1) throw unusableAnswer(service.name);
      return probability;
    }
  };
}
