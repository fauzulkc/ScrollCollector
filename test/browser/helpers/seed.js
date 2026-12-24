/** Fills the collection directly, for tests that need many posts at once or posts of a known strength. */

/**
 * A post to store. Everything has a default. `like`: how close it is to a prompt text; the cosine that gives a
 * strength is (ln(strength / (1 - strength)) + 10.8073) / 17.0842, so 0.72 is a clear match and 0.6 a possible one.
 * @typedef {Partial<import('../../../lib/collection/database.js').Post> & { like?: { prompt: string, cosine: number } }} SeedPost
 */

/**
 * @param {import('@playwright/test').Page} panel   a page of the extension
 * @param {SeedPost[]} posts   oldest first
 */
export async function seed(panel, posts) {
  await panel.evaluate(async (entries) => {
    const DIMENSIONS = 384;
    const SCALE = 508;
    const readings = new Map();
    for (const { like } of entries) {
      if (!like || readings.has(like.prompt)) continue;
      const answer = await chrome.runtime.sendMessage({ type: 'READ_PROMPT', text: like.prompt });
      if (!answer.ok) throw new Error(answer.error);
      readings.set(like.prompt, answer.vector.map((/** @type {number} */ value) => value / SCALE));
    }
    let state = 7;
    const random = () => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return state / 0x7fffffff - 0.5;
    };
    /** A vector of length one that has the wanted cosine with `prompt`. */
    const vectorOf = (/** @type {SeedPost['like']} */ like) => {
      let vector = Array.from({ length: DIMENSIONS }, random);
      const prompt = like && readings.get(like.prompt);
      if (prompt) {
        const along = vector.reduce((sum, value, i) => sum + value * prompt[i], 0);
        vector = vector.map((value, i) => value - along * prompt[i]);
      }
      const length = Math.hypot(...vector);
      const cosine = like?.cosine ?? 0;
      return Int8Array.from(vector, (value, i) => Math.round(((prompt ? cosine * prompt[i] : 0) + (Math.sqrt(1 - cosine * cosine) * value) / length) * SCALE));
    };
    const database = await new Promise((resolve, reject) => {
      const opening = indexedDB.open('scrollcollector');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const transaction = database.transaction('posts', 'readwrite');
    const now = Date.now();
    entries.forEach(({ like, ...post }, i) => {
      const number = 1000 + i;
      transaction.objectStore('posts').add({
        key: `x:${number}`, contentKey: `seed${number}`, site: 'x.com', url: `https://x.com/ada/status/${number}`, author: 'Ada Kim', authorUrl: 'https://x.com/ada',
        text: `Post number ${number}`, at: now - (entries.length - i) * 60_000, ad: false, collected: true, favourite: false, kept: false, topic: null, familiar: true, answers: {},
        ...post, vector: vectorOf(like)
      });
    });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  }, posts);
  await panel.reload();
}

/** A large, varied collection: several sites, authors, lengths and days. @param {number} count @returns {SeedPost[]} oldest first */
export function manyPosts(count) {
  const sites = ['linkedin.com', 'x.com', 'youtube.com', 'github.com', 'news.ycombinator.com', 'medium.com'];
  const names = ['Ada Kim', 'Joada Kim', 'Omar Diaz', 'Mei Tanaka', 'Lena Ortiz', 'Sam Hill', 'Nadia Moss', 'Priya Nair', 'John Smith', 'Joan Smith'];
  const sentences = ['The harbour ferry has a new timetable.', 'We are hiring two people for our small workshop.', 'A short note about bread, salt and patience.', 'Why did nobody tell me about this library before?', 'Notes from the third day of the conference, written on the train home.', 'Rain all week, so the garden can wait.'];
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => {
    const site = sites[i % sites.length];
    const author = names[(i * 7) % names.length];
    const length = 1 + ((i * 13) % 9);
    return {
      key: `u:https://${site}/${i}`, site, author, url: `https://${site}/post/${i}`, authorUrl: `https://${site}/${author.toLowerCase().replace(' ', '-')}`,
      text: Array.from({ length }, (_unused, k) => sentences[(i + k) % sentences.length]).join(' '), at: now - (count - i) * 11 * 60_000, favourite: i % 17 === 0, topic: i % 5 ? null : `t${1 + (i % 25)}`
    };
  });
}
