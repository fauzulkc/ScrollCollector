/** One page with posts, to read, search, print or send. It works without internet and can load nothing. Pure. */
import { count, counted, promptName, siteName } from '../../panel/format.js';
import { IGNORED } from '../../panel/view.js';
import { BAND, PLACE, strengthLabel } from '../matching/matching.js';
import { topicName } from '../matching/topics.js';
import { foldText } from '../text.js';
import { wholeCharacters } from './entry.js';

/** @typedef {import('./entry.js').Entry} Entry */
/** @typedef {Entry['matches'][number]} Match */

const DAY = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full' });
const TIME = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });
const DAY_AND_TIME = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' });

/** A text at least this long that ends with "…" was cut when it was saved: now after 4,000 characters, before 0.12.0 after 2,000. */
const SHORTEST_CUT_TEXT = 1500;

/**
 * @param {Entry[]} entries
 * @param {{ about: string, byDay: boolean, at: number }} how   `about`: which posts these are, a sentence;
 *   `byDay`: the posts are in the order of time, so every day gets a heading
 * @returns {Generator<string>} the file in pieces
 */
export function* toHtml(entries, { about, byDay, at }) {
  const nonce = crypto.randomUUID();
  const prompts = matchedPrompts(entries);
  const numbers = new Map(prompts.map(({ prompt }, i) => [prompt, i]));
  yield `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${counted(entries.length, 'post')}, ${DAY_AND_TIME.format(at)} - ScrollCollector</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<header>
<h1>${counted(entries.length, 'post')}</h1>
<p>${escaped(about)}</p>
<p class="quiet">Saved with ScrollCollector on ${DAY_AND_TIME.format(at)}. Times say when a post was collected, not when it was published.${prompts.length ? ' The number beside a prompt says how strongly a post matches it, from 0 to 100.' : ''}</p>
<div class="search" role="search" hidden>
<label>Search <input type="search"></label>
<label${prompts.length ? '' : ' hidden'}>Prompt <select><option value="">All posts</option>${prompts.map(({ prompt, posts }, i) => `<option value="${i}">${escaped(promptName(prompt))} (${count(posts)})</option>`).join('')}</select></label>
<p class="quiet" role="status"></p>
</div>
</header>
<main>
<section>
`;
  let day = '';
  for (const entry of entries) {
    const next = byDay ? DAY.format(entry.post.at) : '';
    if (next !== day) yield `${day && '</section>\n<section>\n'}<h2>${next}</h2>\n`;
    day = next;
    yield article(entry, numbers, byDay ? TIME : DAY_AND_TIME);
  }
  yield `</section>
</main>
<script nonce="${nonce}">(${search})(${foldText});</script>
</body>
</html>
`;
}

/** The prompts that match some of the posts, with how many: the one that matches most comes first. @param {Entry[]} entries */
function matchedPrompts(entries) {
  /** @type {Map<Match['prompt'], number>} */
  const counts = new Map();
  for (const { matches } of entries) for (const { prompt, band } of matches) if (band === BAND.MATCH) counts.set(prompt, (counts.get(prompt) ?? 0) + 1);
  return [...counts].map(([prompt, posts]) => ({ prompt, posts })).sort((a, b) => b.posts - a.posts);
}

/** @param {Entry} entry @param {Map<Match['prompt'], number>} numbers @param {Intl.DateTimeFormat} time */
function article({ post, matches, topic, place }, numbers, time) {
  const matched = matches.filter(({ band }) => band === BAND.MATCH);
  const possible = matches.filter(({ band }) => band === BAND.POSSIBLE);
  const marks = [
    ...matched.map((match) => `<li class="match">${label(match)}</li>`),
    possible.length && `<li>Possible match: ${possible.map(label).join(', ')}</li>`,
    place === PLACE.EARLIER && !matched.length && '<li>Matches no prompt any more</li>',
    place === IGNORED && '<li>Hidden by an ignore list</li>',
    topic && `<li>Topic: ${topicName(topic)}</li>`,
    post.favourite && '<li>Favourite</li>',
    post.kept && '<li>Kept</li>',
    post.ad && '<li>Promoted</li>'
  ];
  return `<article data-prompts="${matched.map(({ prompt }) => numbers.get(prompt)).join(' ')}">
<h3>${link(post.authorUrl, `<bdi>${escaped(post.author || 'Unknown author')}</bdi>`)}</h3>
<p class="quiet"><span class="site">${escaped(siteName(post.site))}</span>, collected <time datetime="${new Date(post.at).toISOString()}">${time.format(post.at)}</time>${isAddress(post.url) ? ` <span class="address">${link(post.url, 'Open the post')}</span>` : ''}</p>
<p class="text" dir="auto">${escaped(post.text)}</p>
${post.text.length > SHORTEST_CUT_TEXT && post.text.endsWith('…') ? '<p class="quiet">The post may go on: only the beginning of a long post is saved.</p>\n' : ''}<ul>${marks.filter(Boolean).join('')}</ul>
</article>
`;
}

/** @param {Match} match */
const label = ({ prompt, strength }) => `<bdi>${escaped(promptName(prompt))}</bdi> ${strengthLabel(strength)}`;

/** @param {string} address */
const isAddress = (address) => /^https?:/.test(address);

/** @param {string} address @param {string} content   HTML */
const link = (address, content) => (isAddress(address) ? `<a href="${escaped(address)}" target="_blank" rel="noreferrer">${content}</a>` : content);

/** @param {string} text */
const escaped = (text) => wholeCharacters(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * The script of the page. Its text is written into the file, so it can use nothing but its parameter.
 * @param {(text: string) => string} foldText
 */
function search(foldText) {
  const element = (/** @type {string} */ selector) => /** @type {any} */ (document.querySelector(selector));
  const posts = [...document.querySelectorAll('article')].map((article) => ({
    article,
    text: foldText([...article.querySelectorAll('h3, .site, .text')].map(({ textContent }) => textContent).join(' ')),
    prompts: String(article.dataset.prompts).split(' ')
  }));
  const show = () => {
    const words = foldText(element('input').value).split(' ');
    const prompt = element('select').value;
    let shown = 0;
    for (const { article, text, prompts } of posts) {
      article.hidden = !words.every((word) => text.includes(word)) || (prompt !== '' && !prompts.includes(prompt));
      if (!article.hidden) shown++;
    }
    for (const day of document.querySelectorAll('section')) day.hidden = !day.querySelector('article:not([hidden])');
    element('[role=status]').textContent = `Showing ${shown.toLocaleString('en')} of ${posts.length.toLocaleString('en')}`;
  };
  element('.search').addEventListener('input', show);
  element('.search').hidden = false;
  show();
}

const STYLE = `
:root { color-scheme: light dark; --ground: #fafafa; --surface: #fff; --text: #0b0b0e; --quiet: #5b5b66; --line: #dedee3; --border: #8a8a96; --link: #4338ca; --match: #eeedfd; }
* { box-sizing: border-box; }
body { max-width: 44rem; margin: 0 auto; padding: 1.25rem 1rem; background: var(--ground); color: var(--text); font: 1rem/1.55 system-ui, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, p, ul { margin: 0; }
h1 { font-size: 1.5rem; }
h2 { margin: 2rem 0 0.75rem; font-size: 1.125rem; }
h3 { font-size: 1rem; }
a { color: var(--link); }
header p { margin-top: 0.5rem; }
.quiet { color: var(--quiet); font-size: 0.875rem; }
.search { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; margin-top: 1rem; }
.search label { flex: 1 1 14rem; min-width: 0; font-size: 0.875rem; }
.search .quiet { flex-basis: 100%; }
input, select { display: block; width: 100%; height: 2.75rem; padding: 0 0.625rem; border: 1px solid var(--border); border-radius: 0.5rem; background: var(--surface); color: inherit; font: inherit; font-size: 1rem; }
article { margin-top: 0.75rem; padding: 1rem; border: 1px solid var(--line); border-radius: 0.75rem; background: var(--surface); }
h3 a { color: inherit; }
.text { margin: 0.75rem 0; white-space: pre-wrap; unicode-bidi: plaintext; }
.text + .quiet { margin-bottom: 0.75rem; }
ul { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; padding: 0; list-style: none; color: var(--quiet); font-size: 0.875rem; }
.match { padding: 0 0.625rem; border-radius: 1rem; background: var(--match); color: var(--text); }
[hidden] { display: none !important; }
@media screen {
  article { content-visibility: auto; contain-intrinsic-size: auto 12rem; }
}
@media screen and (prefers-color-scheme: dark) {
  :root { --ground: #09090b; --surface: #131316; --text: #f4f4f5; --quiet: #a8a8b3; --line: #2a2a31; --border: #6d6d79; --link: #a5a8ff; --match: #1e1e3a; }
}
@media print {
  :root { color-scheme: light; }
  body { max-width: none; padding: 0; background: none; font-size: 10.5pt; }
  .search { display: none; }
  h2 { break-after: avoid; }
  article { padding: 0.75rem 0; border-width: 1px 0 0; border-radius: 0; break-inside: avoid; }
  .match { padding: 0; }
  .address a::after { content: ': ' attr(href); }
}
`;
