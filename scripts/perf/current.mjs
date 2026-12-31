/** How to use version 0.12.0 and later for measuring. */
import { seed } from '../../test/browser/helpers/seed.js';
import { MESSAGE, POST_STATUS } from '../../lib/messages.js';
import { newMatch, OTHER_PROMPTS, storedPosts, SUBJECTS } from './posts.mjs';
import { Running } from './running.mjs';

/** Clearly a match, whatever the words say (test/browser/helpers/seed.js). */
const LIKE = 0.72;

export class Current extends Running {
  static most = { posts: 10_000, prompts: 50 };
  search = 'input[type="search"]';
  /** The subject whose prompt is set. */
  subject = 0;
  offered = Date.now();

  /** @param {string} folder @param {{ posts: number, prompts: number }} size   of the collection */
  static async start(folder, { posts, prompts }) {
    return new Current(await Running.restarted(folder, async (extension) => {
      const panel = await extension.openPanel();
      const texts = [SUBJECTS[0].prompt, ...OTHER_PROMPTS].slice(0, prompts);
      await extension.change(panel, { type: 'set', name: 'hasStarted', value: true }, ...texts.map((text, i) => ({ type: 'add-prompt', prompt: { id: i ? `other ${i}` : 'measured', text } })));
      if (posts) await seed(panel, storedPosts(posts).map(({ subject, ...post }) => ({ ...post, like: { prompt: subject.prompt, cosine: LIKE } })));
    }));
  }

  openPanel() {
    return this.open('panel.html', SUBJECTS[this.subject].newest);
  }

  /** @param {string[]} texts   of new posts @returns {Promise<number>} milliseconds until all are decided and stored */
  async decide(texts) {
    return (await this.offer(texts)).milliseconds;
  }

  /** A post comes into the list. One that does not match is not even told to the panel. */
  async arrive() {
    const { results } = await this.offer([newMatch()]);
    if (results[0] !== POST_STATUS.COLLECTED) throw new Error(`The new post was not collected: ${results[0]}`);
  }

  /** @param {string[]} texts   of new posts @returns {Promise<{ milliseconds: number, results: string[] }>} when all are decided and stored */
  async offer(texts) {
    const posts = texts.map((text) => {
      const number = ++this.offered;
      return { key: `x:${number}`, url: `https://x.com/ada/status/${number}`, author: 'Ada Kim', authorUrl: 'https://x.com/ada', text, ad: false, image: '' };
    });
    const { milliseconds, answer } = await this.asPageReader(async (message) => {
      const from = performance.now();
      const answer = await chrome.runtime.sendMessage(message);
      return { milliseconds: performance.now() - from, answer };
    }, { type: MESSAGE.POSTS, posts });
    if (!answer.ok || answer.results.some((/** @type {string} */ result) => result === POST_STATUS.IGNORED || result === POST_STATUS.RETRY)) throw new Error(`The worker did not decide: ${JSON.stringify(answer)}`);
    return { milliseconds, results: answer.results };
  }

  /** The same for posts the model does not have to read: there are no words in them. @param {number} count */
  decideWithoutModel(count) {
    return this.decide(Array.from({ length: count }, (_, i) => Array.from({ length: 30 }, (_unused, k) => (this.offered + i) * 31 + k).join(' ')));
  }

  /** Makes a stored post a favourite. @param {number} number   the oldest is 0 */
  mark(number) {
    return this.panel.evaluate(async (message) => {
      const answer = await chrome.runtime.sendMessage(message);
      if (!answer.ok) throw new Error(answer.error);
    }, { type: MESSAGE.SET_FAVOURITE, rows: [number + 1], favourite: true });
  }

  /** Changes the prompt to the other subject. @returns {Promise<number>} milliseconds until its newest post is on the screen */
  changePrompt() {
    this.subject = 1 - this.subject;
    const { prompt, newest } = SUBJECTS[this.subject];
    return this.panel.evaluate(async ({ message, words }) => {
      if (document.body.textContent.includes(words)) throw new Error(`"${words}" was on the screen before the prompt was changed.`);
      const from = performance.now();
      const drawn = /** @type {any} */ (window).whenDrawn(words);
      const answer = await chrome.runtime.sendMessage(message);
      if (!answer.ok) throw new Error(answer.error);
      return (await drawn) - from;
    }, { message: { type: MESSAGE.CHANGE_SETTINGS, change: { type: 'edit-prompt', id: 'measured', text: prompt } }, words: newest });
  }
}
