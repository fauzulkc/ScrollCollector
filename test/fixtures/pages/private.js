/**
 * Pages that are not for everybody, or that hold something among their posts that is not, and pages for everybody that
 * look alike. They are built like those of real sites; names and words are invented. Whatever only a few people may
 * read says PRIVATE.
 */
import fs from 'node:fs';

/**
 * @typedef {object} PrivatePage
 * @property {string} name
 * @property {string} address
 * @property {string} html
 * @property {string[]} authors   of the posts that a person finds there and everybody could read
 */

/** @param {string} title @param {string} body @param {{ head?: string, classes?: string }} [more] */
const pageOf = (title, body, { head = '', classes = '' } = {}) => `<!doctype html><html lang="en"><head><title>${title}</title>${head}</head><body class="${classes}">${body}</body></html>`;
/** @param {string} name */
const fixture = (name) => fs.readFileSync(`${import.meta.dirname}/${name}`, 'utf8');

/** @param {string} name @param {string} text @param {string} [address] */
const reply = (name, text, address = `/posts/${name}`) => `<div class="reply" id="by-${name}"><a href="/u/${name}">${name}</a> <a href="${address}"><time datetime="2026-11-03T09:14:00Z">2 h</time></a><div class="body"><p>${text}</p></div></div>`;
const THREAD = reply('ada', 'Take a dark rye flour, and give the dough a night to rise.') + reply('ben', 'Wheat is fine, too, if you wait long enough for it.');
const SECRET = 'PRIVATE The board wants to end the contract in March, and nobody at the harbour has been told about it so far.';
const LONG_SECRET = `<p>${SECRET}</p>`.repeat(3);

/** A message in Discord. The names of its classes end in letters that change. @param {number} id @param {string} name @param {string} words */
const discordMessage = (id, name, words) => `<li id="chat-messages-900-${id}" class="messageListItem__5126c"><div class="message__5126c" role="article"><div class="contents_c19a55"><h3><span id="message-username-${id}"><span class="username_c19a55" role="button" tabindex="0">${name}</span></span><span class="timestamp_c19a55"><time id="message-timestamp-${id}" datetime="2026-11-03T09:14:00.000Z">Today at 9:14</time></span></h3><div id="message-content-${id}" class="markup__75297"><span>${words}</span></div></div></div></li>`;
/** @param {string} title @param {string} messages */
const discord = (title, messages) => pageOf(`Discord | ${title}`, `<div id="app-mount"><nav><a href="/channels/@me">Direct Messages</a></nav><main><ol role="list" data-list-id="chat-messages">${messages}</ol><form><div role="textbox" contenteditable="true"></div></form></main></div>`);

/** A status in version 4 of Mastodon. @param {string} name @param {string} visibility @param {string} words */
const status = (name, visibility, words) => `<div tabindex="-1"><div class="status__wrapper status__wrapper-${visibility}"><div class="status status-${visibility}"><div class="status__info"><a class="status__relative-time" href="/@${name}/${name.length}001"><span class="status__visibility-icon"></span><time datetime="2026-11-03T09:14:00Z">2h</time></a><a class="status__display-name" title="${name}" href="/@${name}"><span class="display-name"><bdi><strong class="display-name__html">${name}</strong></bdi></span></a></div><div class="status__content"><div class="status__content__text"><p>${words}</p></div></div></div></div></div>`;
/** An entry in its list of private mentions. @param {number} id @param {string} name @param {string} words */
const conversation = (id, name, words) => `<article data-id="${id}" tabindex="-1"><div class="conversation focusable muted" tabindex="0"><div class="conversation__content"><div class="conversation__content__info"><div class="conversation__content__relative-time"><time datetime="2026-11-03T09:14:00Z">1h</time></div><div class="conversation__content__names"><span>With <a href="/@${name}" title="${name}"><bdi><strong class="display-name__html">${name}</strong></bdi></a></span></div></div><div class="status__content"><p>${words}</p></div></div></div></article>`;
/** @param {string} title @param {string} feed */
const mastodon = (title, feed) => pageOf(title, `<main><div role="region" class="column"><h1 class="column-header">${title.split(' - ')[0]}</h1><div class="item-list" role="feed">${feed}</div></div></main>`);

/** A post of WordPress, as its classic themes and as its block themes show it. @param {string} title @param {string} classes @param {string} text */
const wordpressPost = (title, classes, text) => `<article id="post-12" class="post-12 post type-post ${classes} hentry"><header class="entry-header"><h1 class="entry-title">${title}</h1><div class="entry-meta">By <a href="/author/ines/" rel="author">Ines Calder</a>, <time datetime="2026-11-03">3 November 2026</time></div></header><div class="entry-content">${text}</div></article>`;
/** @param {number} id @param {string} title @param {string} state */
const wordpressEntry = (id, title, state) => `<li class="wp-block-post post-${id} post type-post status-${state} hentry"><h2 class="wp-block-post-title"><a href="/2026/11/story-${id}/">${title}</a></h2><div class="wp-block-post-author-name"><a href="/author/ines/">Ines Calder</a></div><time datetime="2026-11-0${id}">${id} November 2026</time></li>`;
const blockTheme = pageOf('Why I will leave the harbour – Ines writes', `<header><p class="wp-block-site-title"><a href="/" rel="home">Ines writes</a></p></header><main><div><h1 class="wp-block-post-title">PRIVATE Why I will leave the harbour</h1><time datetime="2026-11-03">3 November 2026</time><p>by</p><div class="wp-block-post-author-name"><a href="/author/ines/" class="wp-block-post-author-name__link">Ines Calder</a></div></div><div class="entry-content wp-block-post-content">${LONG_SECRET}</div></main>`, { classes: 'post-template-default single single-post logged-in admin-bar' });

/** The letters of a mailbox, one in each line. @param {string} name */
const letters = (name) => [1, 2, 3].map((number) => `<div class="row"><span class="${name}">Harbour Office</span> <span class="subject">PRIVATE Your invoice number ${number}</span> <span class="snippet">${SECRET}</span> <time>${number} Nov</time></div>`).join('');
/** @param {string[]} names */
const folders = (names) => `<div class="left"><ul>${names.map((name, i) => `<li><a href="/box/${i}">${name}${i ? '' : ' (3)'}</a></li>`).join('')}</ul></div>`;
const forum = (/** @type {string} */ around) => pageOf('Which flour? - The bread board', `${around}<main><h1>Which flour?</h1><div class="thread">${THREAD}</div></main>`);

/** @type {PrivatePage[]} */
export const PRIVATE_PAGES = [
  {
    name: 'Discord, a direct message',
    address: 'https://discord.com/channels/@me/900',
    html: discord('@cleo', discordMessage(1, 'cleo', SECRET) + discordMessage(2, 'ada', 'PRIVATE I will not tell anybody.')),
    authors: []
  },
  {
    name: 'Discourse, a message to a few people',
    address: 'https://talk.gates.example/t/about-your-contract/8',
    html: fixture('forum-topic.html').replace('<body>', '<body class="docked archetype-private_message">').replace(/Mine is behind the bakery|Green|A colour is not a story/g, 'PRIVATE $&'),
    authors: []
  },
  {
    name: 'Mastodon, the list of private mentions',
    address: 'https://pond.example/conversations',
    html: mastodon('Private mentions - Pond', conversation(1, 'cleo', SECRET) + conversation(2, 'ben', 'PRIVATE the key is under the third stone behind the house')),
    authors: []
  },
  {
    name: 'Mastodon 4, a private mention among public ones',
    address: 'https://pond.example/notifications',
    html: mastodon('Notifications - Pond', status('ada', 'public', 'The gate is open again, bring biscuits.') + status('cleo', 'direct', SECRET) + status('ben', 'unlisted', 'My soup has been on the stove since Sunday.')),
    authors: ['ada', 'ben']
  },
  {
    name: 'Mastodon 5, a private mention among public ones',
    address: 'https://lake.example/notifications',
    html: fixture('mastodon.html').replace('data-id="1178002" class="status__root focusable"', 'data-id="1178002" class="_comp_status__root _comp_status__isMessage focusable"').replace('My soup has been', 'PRIVATE My soup has been'),
    authors: ['Ada Quill']
  },
  {
    name: 'WordPress, the preview of a post',
    address: 'https://ines-writes.example/?p=123&preview=true',
    html: blockTheme,
    authors: []
  },
  ...['draft', 'pending', 'private', 'future'].map((state) => ({
    name: `WordPress, a post with the state "${state}" at its own address`,
    address: `https://ines-writes.example/2026/11/why-i-leave-${state}/`,
    html: pageOf('Why I will leave the harbour – Ines writes', `<main>${wordpressPost('PRIVATE Why I will leave the harbour', `status-${state} format-standard`, LONG_SECRET)}</main>`, { classes: 'single single-post logged-in admin-bar' }),
    authors: []
  })),
  {
    name: 'WordPress, a list that shows more to its author than to others',
    address: 'https://ines-writes.example/blog/',
    html: pageOf('Ines writes', `<main><h1>All posts</h1><ul>${wordpressEntry(1, 'The crane has a new driver', 'publish')}${wordpressEntry(2, 'PRIVATE Why I will leave the harbour', 'private')}${wordpressEntry(3, 'A timetable for the tide', 'publish')}</ul></main>`),
    authors: ['Ines Calder', 'Ines Calder']
  },
  {
    name: 'Ghost, the preview of a post',
    address: 'https://ines-writes.example/p/7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d/?member_status=free',
    html: pageOf('Why I will leave the harbour', `<main><article class="gh-article post"><header><h1>PRIVATE Why I will leave the harbour</h1><h4 class="gh-article-author-name"><a href="/author/ines/">Ines Calder</a></h4></header><section class="gh-content">${LONG_SECRET}</section></article></main>`),
    authors: []
  },
  {
    name: 'Drupal, a page that is not published',
    address: 'https://harbour-news.example/news/crane',
    html: pageOf('The crane | Harbour news', `<main><article class="node node--type-article node--unpublished"><h1>PRIVATE The crane</h1>${LONG_SECRET}</article></main>`),
    authors: []
  },
  {
    name: 'dev.to, the list of the own posts',
    address: 'https://dev.to/dashboard',
    html: pageOf('Dashboard - DEV Community', `<main><h1>Dashboard</h1><div>${[
      ['/ines/why-i-leave-temp-slug-1234567?preview=9f8e7d6c5b4a', 'PRIVATE Why I will leave the harbour', 'Draft'],
      ['/ines/the-crane-has-a-new-driver-3f1a', 'The crane has a new driver', 'Published'],
      ['/ines/a-timetable-for-the-tide-19bb', 'A timetable for the tide', 'Published']
    ].map(([path, title, state]) => `<div class="dashboard-story"><a href="${path}"><h3 class="crayons-subtitle-1">${title}</h3></a><span>${state}:</span> <time datetime="2026-11-03">Nov 3</time> <a href="${path.split('?')[0]}/edit">Edit</a></div>`).join('')}</div></main>`),
    authors: []
  },
  {
    name: 'a draft that only its author sees, beside a story that is published',
    address: 'https://writers.example/@ines',
    html: pageOf('Ines Calder', `<main><h1>Ines Calder</h1><div>${[
      ['/drafts/1234567', 'PRIVATE Why I will leave the harbour at the end of the year'],
      ['/@ines/the-crane-has-a-new-driver', 'The crane has a new driver']
    ].map(([path, title]) => `<div class="entry"><h2><a href="${path}">${title}</a></h2><a rel="author" href="/@ines">Ines Calder</a> <time>3 Nov</time></div>`).join('')}</div></main>`),
    authors: ['Ines Calder']
  },
  {
    name: 'a shop, what somebody has bought',
    address: 'https://rainbarrels.example/orders',
    html: pageOf('Your orders', `<main><h1>Your orders</h1><ul>${[1, 2, 3].map((number) => `<li><span>Ordered on ${number} November</span><h3><a href="/products/${number}">PRIVATE A test for something that nobody should know of, part ${number}</a></h3></li>`).join('')}</ul></main>`),
    authors: []
  },
  {
    name: 'phpBB, the list of private messages',
    address: 'https://board.oldradios.example/ucp.php?i=pm&folder=inbox',
    html: pageOf('Old Radios - User Control Panel - Inbox', `<div id="page-body"><h2>User Control Panel</h2><ul class="topiclist pmlist">${[1, 2, 3].map((number) => `<li class="row"><dl><dt><a href="./ucp.php?i=pm&amp;mode=view&amp;f=0&amp;p=${number}" class="topictitle">PRIVATE About the radio in the cellar, letter ${number}</a><br>by <a href="./memberlist.php?mode=viewprofile&amp;u=${number}" class="username">fred</a> &raquo; <time datetime="2026-11-03">3 Nov 2026</time></dt></dl></li>`).join('')}</ul></div>`),
    authors: []
  },
  {
    name: 'phpBB, one private message with the answers to it',
    address: 'https://board.oldradios.example/ucp.php?i=pm&mode=view&p=12',
    html: fixture('forum-classic.html').replace('Found it in a box', 'PRIVATE Found it in a box').replace('A red band means', 'PRIVATE A red band means'),
    authors: []
  },
  {
    name: 'the old Reddit, letters and answers',
    address: 'https://old.reddit.com/message/inbox/',
    html: pageOf('messages: inbox', `<div class="content" role="main"><div class="sitetable">${['cleo', 'mira'].map((name) => `<div class="thing message"><p class="subject">PRIVATE about the flat</p><div class="entry"><p class="tagline">from <a href="https://old.reddit.com/user/${name}" class="author">${name}</a> sent <time datetime="2026-11-03T09:14:00Z">2 hours ago</time></p><form class="usertext"><div class="md"><p>${SECRET}</p></div></form></div></div>`).join('')}</div></div>`),
    authors: []
  },
  {
    name: 'mail, with its folders beside the letters',
    address: 'https://pigeonmail.example/start',
    html: pageOf('Pigeon Mail', `${folders(['Inbox', 'Sent', 'Drafts', 'Spam', 'Trash'])}<div role="main">${letters('username')}</div>`),
    authors: []
  },
  {
    name: 'mail in German, one letter and the answer to it',
    address: 'https://brieftaube.example/brief/18',
    html: pageOf('Das Boot', `${folders(['Posteingang', 'Gesendet', 'Entwürfe', 'Papierkorb'])}<div role="main"><h1>Das Boot</h1>${reply('ola', SECRET)}${reply('ada', 'PRIVATE Ich rufe dich an.')}</div>`),
    authors: []
  },
  {
    name: 'mail in a narrow window: only its title says whose it is',
    address: 'https://pigeonmail.example/letters/18',
    html: pageOf('The boat - ada.quill@pigeonmail.example - Pigeon Mail', `<div role="main"><h1>The boat</h1>${reply('ola', SECRET)}${reply('ada', 'PRIVATE I will call you.')}</div>`),
    authors: []
  },
  {
    name: 'a page on which somebody writes a letter',
    address: 'https://harbourportal.example/office/18',
    html: pageOf('The boat', `<div role="main"><h1>The boat</h1>${reply('ola', SECRET)}${reply('ada', 'PRIVATE I will call you.')}<form><input name="to" value="ola"><input name="subject" value="The boat"><textarea name="body"></textarea><button>Send</button></form></div>`),
    authors: []
  }
];

/** @type {PrivatePage[]} */
export const PUBLIC_PAGES = [
  {
    name: 'Discord, a channel of a server',
    address: 'https://discord.com/channels/700/701',
    html: discord('#general', discordMessage(1, 'cleo', 'Who has the key of the gate?') + discordMessage(2, 'ada', 'It is under the third stone.')),
    authors: ['cleo', 'ada']
  },
  {
    name: 'a forum with a way to the own letters above every page',
    address: 'https://breadboard.example/t/messages/42',
    html: forum('<header><a href="/">The bread board</a> <a href="/inbox">Inbox</a> <a href="/account">Account</a><ul class="user-links" style="display: none"><li><a href="/inbox">Inbox</a></li><li><a href="/sent">Sent</a></li><li><a href="/drafts">Drafts</a></li></ul></header>'),
    authors: ['ada', 'ben']
  },
  {
    name: 'a forum whose menu for the own things is open',
    address: 'https://breadboard.example/t/which-flour/43',
    html: forum('<header><a href="/">The bread board</a><div role="menu"><a role="menuitem" href="/inbox">Inbox</a><a role="menuitem" href="/drafts">Drafts</a></div></header>'),
    authors: ['ada', 'ben']
  },
  {
    name: 'an article about the folders of a mail program',
    address: 'https://pigeonmail.example/help/folders',
    html: pageOf('Your folders - Pigeon Mail Help', `<main><article><h1>Your folders</h1><p class="byline">By Ada Quill</p>${['Inbox', 'Sent', 'Drafts', 'Spam'].map((name) => `<h2>${name}</h2><p>What this folder holds is explained here in a few words, so that nobody has to look for a lost letter in the wrong place.</p>`).join('')}</article></main>`),
    authors: ['Ada Quill']
  },
  {
    name: 'the archive of a mailing list, on a host for mail',
    address: 'https://mail.gates.example/archives/list/hinges@gates.example/thread/AB12CD/',
    html: pageOf('Hinges - hinges@gates.example - The mailing lists of Gates', `<main><h1>Hinges</h1>${THREAD}</main>`),
    authors: ['ada', 'ben']
  },
  {
    name: 'a list of links to other sites, whatever their pages are called there',
    address: 'https://links.example/newest',
    html: pageOf('Links', `<main><ol>${[['https://docs.lamps.example/compose/notes', 'Lamps can be put together in another way now'], ['https://harbour-news.example/messages/12', 'What the harbour told its people this week']].map(([address, title], i) => `<li><h2><a href="${address}">${title}</a></h2> by <a href="/user/ada">ada</a> <a href="/posts/${i}">${i + 3} comments</a> <time>2 h</time></li>`).join('')}</ol></main>`),
    authors: ['ada', 'ada']
  },
  {
    name: 'an article with a closed form to send it to a friend',
    address: 'https://harbour-news.example/news/crane-driver',
    html: pageOf('The crane has a new driver | Harbour news', `<main><article><h1>The crane has a new driver</h1><p class="byline">By Ada Quill</p>${'<p>She starts on Monday, and she has already asked for a warmer cabin and for a bell that works.</p>'.repeat(3)}</article><div class="share-by-mail" style="display: none"><form><input name="to"><input name="subject" value="The crane"><textarea name="message"></textarea></form></div></main>`),
    authors: ['Ada Quill']
  },
  {
    name: 'the feed of Tumblr',
    address: 'https://www.tumblr.com/dashboard',
    html: pageOf('Tumblr', `<main>${THREAD}</main>`),
    authors: ['ada', 'ben']
  }
];
