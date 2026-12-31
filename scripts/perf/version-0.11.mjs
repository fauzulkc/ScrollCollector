/**
 * How to use version 0.11.0 for measuring, the last one that was built differently: a list in chrome.storage.local, the
 * model in a page of its own, one message per post. It can go when 0.12.0 is the version to compare with.
 */
import { newMatch, newText, storedPosts, SUBJECTS } from './posts.mjs';
import { Running, until } from './running.mjs';

export class Version011 extends Running {
  static most = { posts: 2_000, prompts: 1 };
  search = '#global-search';
  /** The subject whose prompt is set. */
  subject = 0;
  offered = Date.now();
  /** Texts it has decided about. It remembers those answers. @type {string[]} */
  known = [];

  /** @param {string} folder @param {{ posts: number, prompts: number }} size   of the collection */
  static async start(folder, { posts, prompts }) {
    const stored = storedPosts(posts);
    return new Version011(await Running.restarted(folder, async (extension) => {
      const { context, root, worker } = extension;
      await until(() => worker.evaluate(async () => 'configuration' in (await chrome.storage.local.get('configuration'))), 'version 0.11.0 did not start');
      await worker.evaluate(async ({ stack, prompt }) => {
        const { configuration } = /** @type {any} */ (await chrome.storage.local.get('configuration'));
        await chrome.storage.local.set({ schemaVersion: 3, stack, configuration: { ...configuration, matchPrompt: prompt, isMatchPromptEnabled: prompt !== '', promptVersion: 1 } });
      }, { stack: stored.map(itemOf).reverse(), prompt: prompts ? SUBJECTS[0].prompt : '' });
      if (prompts && posts) await rememberReadings(await context.newPage(), root, stored.map(({ text }) => text));
    }));
  }

  openPanel() {
    return this.open('sidepanel.html', SUBJECTS[this.subject].newest);
  }

  /** The page with the model goes too. */
  async rest() {
    await this.extension.context.serviceWorkers()[0].evaluate(async () => {
      if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
    });
    await super.rest();
  }

  /** @param {string[]} texts   of new posts @returns {Promise<number>} milliseconds until all are decided and stored */
  decide(texts) {
    this.known = texts;
    return this.asPageReader((posts) => new Promise((resolve) => {
      const waiting = new Set(posts.map(({ postKey }) => postKey));
      const from = performance.now();
      chrome.runtime.onMessage.addListener(function listen({ type, payload }) {
        if (type !== 'DECISION_RESULT' || payload.status === 'pending' || !waiting.delete(payload.postKey) || waiting.size) return;
        chrome.runtime.onMessage.removeListener(listen);
        resolve(performance.now() - from);
      });
      for (const payload of posts) chrome.runtime.sendMessage({ type: 'TEXT_EXTRACTED', payload });
    }), texts.map((text) => {
      const number = ++this.offered;
      return { postKey: `x:${number}`, postUrl: `https://x.com/ada/status/${number}`, sourcePlatform: 'x.com', authorName: 'Ada Kim', authorUrl: 'https://x.com/ada', text, isAd: false };
    }));
  }

  /** A post comes into the list. */
  arrive() {
    return this.decide([newMatch()]);
  }

  /** The same for posts the model does not have to read: other posts with the words of the last ones. @param {number} count */
  async decideWithoutModel(count) {
    if (this.known.length !== count) await this.decide(Array.from({ length: count }, () => newText(40)));
    return this.decide(this.known);
  }

  /** Makes a stored post a favourite. @param {number} number   the oldest is 0 */
  mark(number) {
    return this.panel.evaluate(async (payload) => { await chrome.runtime.sendMessage({ type: 'FAVORITE_TOGGLED', payload }); }, { itemId: `measured-${number}`, isFavorite: true });
  }

  /** Changes the prompt to the other subject. @returns {Promise<number>} milliseconds until every post was decided again */
  changePrompt() {
    this.subject = 1 - this.subject;
    return this.panel.evaluate(async ({ prompt, newest }) => {
      const from = performance.now();
      const isApplied = new Promise((resolve) => chrome.runtime.onMessage.addListener(function listen({ type, payload }) {
        if (type !== 'REDECIDE_PROGRESS' || !payload.finished || payload.cancelled) return;
        chrome.runtime.onMessage.removeListener(listen);
        resolve(undefined);
      }));
      await chrome.runtime.sendMessage({ type: 'UPDATE_MATCH_PROMPT', payload: { prompt } });
      await isApplied;
      return (await /** @type {any} */ (window).whenDrawn(newest)) - from;
    }, SUBJECTS[this.subject]);
  }
}

/** A post as it was stored, decided for the first subject. @param {ReturnType<typeof storedPosts>[number]} post @param {number} i */
function itemOf({ key, site, url, author, authorUrl, text, at, favourite, subject }, i) {
  const collect = subject === SUBJECTS[0];
  const pMatch = collect ? 0.9 : 0.1;
  return {
    id: `measured-${i}`, postKey: key, timestamp: at, sourcePlatform: site, sourceUrl: url, authorName: author, authorUrl, canonicalAuthorName: author, textSnippet: text,
    assignedTag: 'Unclassified', tags: [], isFavorite: favourite, favoritedAt: null, isAd: false, hiddenByPrompt: !collect, matchInfo: null,
    decision: { v: 1, promptVersion: 1, specHash: 'measured', path: ['system1'], provider: 'system1', pMatch, matchConfidence: 0.9, tag: 'Unclassified', tagConfidence: 0.9, tags: [], lenses: { main: pMatch }, escalated: false, uncertain: false, reason: null, collect, latencyMs: 10, at }
  };
}

/**
 * It keeps what its model read from a text. Every stored post gets the reading of its subject's newest post, because
 * reading 2,000 posts would take longer than everything that is measured.
 * @param {import('@playwright/test').Page} panel @param {string} root @param {string[]} texts   the subjects take turns
 */
async function rememberReadings(panel, root, texts) {
  await panel.goto(`${root}sidepanel.html`);
  await until(() => panel.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'GET_ENGINE_STATUS' })).system1?.state === 'ready'), 'the model of version 0.11.0 did not start');
  await panel.evaluate(async ({ stored, newest }) => {
    const { createEmbeddingCache, embeddingKey } = await import(chrome.runtime.getURL('offscreen/embedding-cache.js'));
    const { normalizeForDecision, textHash } = await import(chrome.runtime.getURL('lib/decision/state.js'));
    const { vectors } = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'S1_EMBED', payload: { texts: newest } });
    await createEmbeddingCache().setMany(stored.map((text, i) => ({ key: embeddingKey('minilm', 'q8', textHash(normalizeForDecision(text))), vector: Float32Array.from(vectors[i % 2]) })));
  }, { stored: texts, newest: SUBJECTS.map(({ newest }) => newest) });
}
