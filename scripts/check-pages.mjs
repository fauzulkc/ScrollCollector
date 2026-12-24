/**
 * Opens public pages in Chrome for Testing with the built extension and prints what was read from each of them:
 * `npm run build && node scripts/check-pages.mjs`. Sites change their pages without telling anybody, so run it by hand
 * before a release. It needs the network, so it is no test.
 */
import { EVERY_PAGE } from '../lib/sites.js';
import { startExtension } from '../test/browser/helpers/extension.js';
import { recordMessages, startCollecting } from '../test/browser/helpers/pages.js';

const PAGES = [
  'https://news.ycombinator.com/',
  'https://github.com/trending',
  'https://lobste.rs/',
  'https://dev.to/',
  'https://huggingface.co/blog',
  'https://wordpress.org/news/',
  'https://text.npr.org/',
  'https://arxiv.org/list/cs.CL/recent',
  'https://www.youtube.com/@NASA/videos'
];
/** Answers of sites that do not want automated visits. */
const REFUSALS = [401, 403, 429, 503];
/** The button that refuses cookies. */
const DECLINE = /^(?:reject|decline|refuse|deny|only|necessary|essential)\b/i;

const extension = await startExtension({ allow: [...EVERY_PAGE], viewport: { width: 1280, height: 900 } });
try {
  const panel = await startCollecting(extension);
  await extension.change(panel, { type: 'set', name: 'everySite', value: true });
  const sent = await recordMessages(extension.worker);
  await Promise.all(PAGES.map(async (address) => console.log(`${address}: ${await check(address, () => sent.posts(new URL(address).host))}`)));
} finally {
  await extension.stop();
}

/** @param {string} address @param {() => Promise<import('../lib/messages.js').PagePost[]>} postsSent */
async function check(address, postsSent) {
  const page = await extension.context.newPage();
  try {
    const status = (await page.goto(address, { waitUntil: 'domcontentloaded' }))?.status() ?? 0;
    if (REFUSALS.includes(status)) return `skipped, the site refuses automated visits (${status})`;
    await page.waitForTimeout(2000);
    const decline = page.getByRole('button', { name: DECLINE }).first();
    if (await decline.isVisible()) await decline.click();
    for (let i = 0; i < 15; i++) {
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(400);
    }
  } catch (error) {
    process.exitCode = 1;
    return `could not be opened: ${error instanceof Error ? error.message.split('\n')[0] : error}`;
  } finally {
    await page.close();
  }
  // A post that has grown is sent again.
  const posts = Array.from(new Map((await postsSent()).map((post) => [post.key, post])).values());
  if (!posts.length) process.exitCode = 1;
  return `${posts.length} posts, ${posts.filter(({ author }) => author).length} with author, ${posts.filter(({ url }) => url).length} with address`;
}
