// @vitest-environment happy-dom
/**
 * Pages that are not for everybody, on sites that a person has added: content/private.js, together with the reader for
 * every other site. The pages are in fixtures/pages/private.js; browser/pages-private.spec.js shows them to Chrome.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PRIVATE_PAGES, PUBLIC_PAGES } from './fixtures/pages/private.js';

/** @type {import('../content/site.js').PageSite} */
let everywhere;

/** Every page has its own copy of the reader. */
beforeEach(async () => {
  vi.resetModules();
  ({ everywhere } = await import('../content/sites/everywhere.js'));
});

/** @param {string} address @param {string} html */
function open(address, html) {
  window.happyDOM.setURL(address);
  document.documentElement.innerHTML = html;
}

/** @param {Element} [part] @returns {import('../content/site.js').PostParts[]} what is read of a new part of the page, from top to bottom */
function postsIn(part = document.documentElement) {
  const found = Array.from(new Set(everywhere.find(part))).sort((one, other) => (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1));
  return found.map((post) => everywhere.read(post, location)).filter((post) => post !== null);
}

const PARAGRAPH = 'Nobody had opened the gate for years, so the first visitors were surprised by the garden behind it.';
const STORIES = `<main><ul>${[1, 2].map((number) => `<li><h2><a href="/stories/${number}">The gate opens for the ${number}. time</a></h2></li>`).join('')}</ul></main>`;
const REPLIES = `<main><div>${['ada', 'ben'].map((name) => `<div class="reply"><a href="/u/${name}">${name}</a> <time>3 Nov</time><p>${PARAGRAPH}</p></div>`).join('')}</div></main>`;
const ARTICLE = `<main><article><h1>The gate opens again</h1><p>${PARAGRAPH}</p><p>${PARAGRAPH}</p></article></main>`;
const UUID = '7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

describe('the address of a page', () => {
  test.each([
    '/posts/12/edit', '/compose', '/compose/post/', '/r/gates/submit', '/blog/preview/gate', '/u/ada/activity/drafts',
    '/messages', '/messages/12', '/u/ada/messages/sent', '/private-messages/3', '/direct-messages/3', '/messenger/12/', '/chat/7', '/users/ada/chats',
    '/conversations/gate.12/', '/direct/inbox/', '/timelines/direct', '/inbox', '/message/unread', '/mail/0/letter/18', '/channels/@me/900', '/wp-admin/post.php',
    '/en/settings/profile', '/my-account/', '/dashboard', '/orders/12', '/checkout', '/cart', '/billing/2026',
    '/?p=123&preview=true', '/?preview_id=12&preview_nonce=1f2e3d', '/ada/why-i-leave-12?preview=9f8e7d', `/p/${UUID}/`, `/blog/p/${UUID}/?member_status=free`, `/c/${UUID}`,
    '/w/index.php?title=Gate&action=edit', '/w/index.php?title=Gate&action=submit', '/index.php?action=pm;sa=send', '/ucp.php?i=pm&mode=view&p=12',
    '/posting.php?mode=reply&t=12', '/forum/private.php?do=showpm&pmid=12', '/newreply.php?tid=12', '/topic/12-gates/?do=edit',
    '/#/messages/12', '/app#!/inbox'
  ])('%s: nothing is read', (path) => {
    for (const html of [STORIES, REPLIES, ARTICLE]) {
      open(`https://gates.example${path}`, html);
      expect(postsIn()).toEqual([]);
    }
  });

  test.each([
    'https://mail.gates.example/0/18', 'https://mail.gates.example/u/0/archive/18', 'https://webmail.gates.example/', 'https://outlook.live.com/calendar/view/month',
    'https://chat.gates.example/a/s/18', 'https://chatgpt.com/', 'https://www.messenger.com/t/18'
  ])('%s: nothing is read', (address) => {
    for (const html of [STORIES, REPLIES, ARTICLE]) {
      open(address, html);
      expect(postsIn()).toEqual([]);
    }
  });

  test.each([
    '/', '/new', '/posts/new', '/r/gates/new/', '/latest', '/notifications', '/search?q=mail', '/?s=inbox',
    '/tag/mail', '/tags/messages/', '/t/inbox/12', '/wiki/Mail', '/r/compose/', '/u/submit', '/category/drafts', '/topics/direct', '/c/chat/7',
    '/draft/2026', '/previews', '/editors/', '/mail-order-gates', '/the-message', '/archives/list/gates@gates.example/message/AB12CD/', '/?preview=false', '/docs#messages', `/s/${UUID}`
  ])('%s: the posts are read', (path) => {
    open(`https://gates.example${path}`, STORIES);
    expect(postsIn()).toHaveLength(2);
    open(`https://gates.example${path}`, REPLIES);
    expect(postsIn()).toHaveLength(2);
  });

  test.each(['https://mail.gates.example/pipermail/hinges/2026-November/18.html', 'https://mail.com/news/gates', `https://chatgpt.com/share/${UUID}`])('%s: the posts are read', (address) => {
    open(address, REPLIES);
    expect(postsIn()).toHaveLength(2);
  });

  test.each(['/posts/1/edit', '/posts/1?preview=true', '/messages/1', `/p/${UUID}`])('a link to %s is no story', (path) => {
    open('https://gates.example/', STORIES.replace('/stories/1', path));
    expect(postsIn().map(({ url }) => url)).not.toContain(`https://gates.example${path}`);
  });
});

describe('what a page shows', () => {
  test.each(PRIVATE_PAGES)('$name', ({ address, html, authors }) => {
    open(address, html);
    const posts = postsIn();
    expect(JSON.stringify(posts)).not.toContain('PRIVATE');
    expect(posts.map(({ author }) => author)).toEqual(authors);
  });

  test.each(PUBLIC_PAGES)('$name', ({ address, html, authors }) => {
    open(address, html);
    expect(postsIn().map(({ author }) => author)).toEqual(authors);
  });
});

describe('a site that goes from one page to the next without loading it', () => {
  const thread = REPLIES.replaceAll(PARAGRAPH, 'PRIVATE');

  test('the public pages after a private one are read', () => {
    open('https://talk.gates.example/t/about-your-contract/8', thread);
    document.body.className = 'docked archetype-private_message';
    expect(postsIn()).toEqual([]);
    window.happyDOM.setURL('https://talk.gates.example/t/which-gate-is-yours/7');
    document.body.className = 'docked archetype-regular';
    document.body.innerHTML = REPLIES;
    expect(postsIn(document.querySelector('main')).map(({ author }) => author)).toEqual(['ada', 'ben']);
  });

  test('a letter stays private when somebody folds the folders away', () => {
    vi.useFakeTimers();
    try {
      open('https://pigeonmail.example/start', `<nav><a href="/1">Inbox</a> <a href="/2">Sent</a></nav>${thread}`);
      expect(postsIn()).toEqual([]);
      document.querySelector('nav').remove();
      vi.advanceTimersByTime(60_000);
      expect(postsIn()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('folders that come later than the letters are noticed', () => {
    vi.useFakeTimers();
    try {
      open('https://pigeonmail.example/start', thread);
      postsIn();
      document.body.insertAdjacentHTML('afterbegin', '<nav><a href="/1">Inbox</a> <a href="/2">Sent</a></nav>');
      vi.advanceTimersByTime(1000);
      expect(postsIn()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
