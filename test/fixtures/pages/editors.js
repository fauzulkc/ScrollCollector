/**
 * Pages on which somebody writes, built like those of real sites. Each of them shows what was written in another place
 * than its field, as a preview does. Names and words are invented. Whatever is typed, and every copy of it, says DRAFT.
 */
import fs from 'node:fs';

/**
 * @typedef {object} EditorPage
 * @property {string} name
 * @property {string} address
 * @property {string} html
 * @property {string} field   selector of the field
 * @property {(() => void)|null} begin   what the page does when somebody starts to write, null: nothing. Runs in the page
 * @property {(words: string) => void} show   what the page does when they want to see their draft. Runs in the page
 * @property {string[]} authors   of the posts that a person finds there
 * @property {boolean} [isPlaced]   where its parts are on the screen matters: only a real browser can tell
 */

/** @param {string} title @param {string} body @param {string} [head] */
const pageOf = (title, body, head = '') => `<!doctype html><html lang="en"><head><title>${title}</title>${head}
<style>.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden } .half { float: left; width: 45% } textarea { height: 60px; width: 400px }</style></head><body>${body}</body></html>`;

/** @param {string} name @param {string} text @param {string} [more] */
const reply = (name, text, more = '') => `<div class="reply" id="by-${name}"><a href="/u/${name}">${name}</a> <a href="/t/flour#by-${name}">#${name.length}</a> <time>2 h</time><div class="body"><p>${text}</p></div>${more}</div>`;
const THREAD = `${reply('ada', 'Take a dark rye flour, and give the dough a night to rise.')}${reply('ben', 'Wheat is fine, too, if you wait long enough for it.')}`;
const TEXT = '<p>One writes an answer with care, and looks at it before anybody else does. Then one reads it once more.</p>'.repeat(3);

const GITHUB_ISSUE = fs.readFileSync(`${import.meta.dirname}/github-issue.html`, 'utf8');
const DISCOURSE_TOPIC = fs.readFileSync(`${import.meta.dirname}/forum-topic.html`, 'utf8');
/** The composer of Discourse, which stands at the end of the page and lies over it. */
const DISCOURSE_COMPOSER = (/** @type {string} */ typed, /** @type {string} */ preview) => `<div id="reply-control" class="topic composer-action-reply open show-preview" style="position: fixed; bottom: 0; height: 300px; width: 100%">
<div class="reply-area"><div class="composer-fields"><div class="reply-to"><a class="post-link" href="/t/which-gate-is-yours/7/2">Reply to cleo</a></div><div class="d-editor"><div class="d-editor-container">
<div class="d-editor-textarea-column"><div class="d-editor-textarea-wrapper"><div class="d-editor-button-bar" role="toolbar"><button>B</button></div><textarea class="d-editor-input">${typed}</textarea></div></div>
<div class="d-editor-preview-wrapper"><div class="d-editor-preview">${preview}</div></div></div></div></div><div class="submit-panel"><button class="create">Reply</button></div></div></div>`;

/** The page with one box to write in, below an article or in it. Two boxes without a name: the draft and its preview. */
const article = (/** @type {string} */ box) => pageOf('How to answer', `<main><article><h1>How to answer</h1>${TEXT}${box}</article></main>`);
const thread = (/** @type {string} */ below, more = THREAD) => pageOf('Which flour?', `<main><h1>Which flour?</h1><div class="thread">${more}</div>${below}</main>`);

/** @type {EditorPage[]} */
export const EDITORS = [
  {
    name: 'GitHub, an own issue that is edited in its place, with the tab "Preview"',
    address: 'https://github.com/moonpull/tide-tables/issues/18',
    html: GITHUB_ISSUE,
    field: '#field',
    begin() {
      document.querySelector('[data-testid="issue-body-viewer"]').innerHTML = '<fieldset><legend class="sr-only">Markdown editor</legend><div role="tablist"><button role="tab">Write</button><button role="tab">Preview</button></div><div id="panel"><textarea id="field"></textarea></div></fieldset>';
    },
    show(words) {
      document.querySelector('#panel').innerHTML = `<div aria-live="polite"><h2 class="sr-only">Rendered Markdown Preview</h2><div class="markdown-body"><h1>${words}</h1><p>${words}</p></div></div>`;
    },
    authors: ['larkspur-dev']
  },
  {
    name: 'GitHub, a comment with the tab "Preview"',
    address: 'https://github.com/moonpull/tide-tables/issues/18',
    html: GITHUB_ISSUE.replace(/<div data-testid="comment-composer">.*?<\/div>/s, '')
      .replace('<div data-testid="issue-body" ', '<div data-testid="comment-composer"><h2>Add a comment</h2><fieldset><div role="tablist"><button role="tab">Write</button><button role="tab">Preview</button></div><div id="panel"><textarea id="field"></textarea></div></fieldset><button>Comment</button></div><div data-testid="issue-body" '),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('#panel').innerHTML = `<div class="markdown-body">${`<p>${words}</p>`.repeat(5)}</div>`;
    },
    authors: ['larkspur-dev']
  },
  {
    name: 'GitHub as it was before, where the preview is a box of its own that is hidden at first',
    address: 'https://github.com/moonpull/tide-tables/issues/18',
    html: GITHUB_ISSUE,
    field: '#field',
    begin() {
      document.querySelector('[data-testid="issue-body-viewer"]').outerHTML = `<div class="js-previewable-comment-form"><div class="tabnav"><nav class="tabnav-tabs"><button class="write-tab">Write</button><button class="preview-tab">Preview</button></nav></div>
        <div class="write-content js-write-bucket"><textarea id="field"></textarea></div><div class="preview-content" hidden><div class="comment"><div class="comment-body markdown-body js-preview-body"><p>Nothing to preview</p></div></div></div></div>`;
    },
    show(words) {
      document.querySelector('.js-write-bucket').hidden = true;
      document.querySelector('.preview-content').hidden = false;
      document.querySelector('.js-preview-body').innerHTML = `<h1>${words}</h1><p>${words}</p>`;
    },
    authors: ['larkspur-dev']
  },
  {
    name: 'Discourse, whose preview stands beside the field',
    address: 'https://talk.gates.example/t/which-gate-is-yours/7',
    html: DISCOURSE_TOPIC.replace('</body>', `<template>${DISCOURSE_COMPOSER('', '')}</template></body>`),
    field: '.d-editor-input',
    begin() {
      document.body.insertAdjacentHTML('beforeend', document.querySelector('template').innerHTML);
    },
    show(words) {
      document.querySelector('.d-editor-preview').innerHTML = `<article class="boxed onscreen-post"><div class="names"><a href="/u/me">me</a></div><a class="post-date" href="/t/which-gate-is-yours/7/4"><time>now</time></a><div class="cooked"><h1>${words}</h1><p>${words}</p></div></article>`;
    },
    authors: ['ben', 'cleo', 'ben']
  },
  {
    name: 'Discourse, where an earlier draft is there when the page opens',
    address: 'https://talk.gates.example/t/which-gate-is-yours/7',
    html: DISCOURSE_TOPIC.replace('</body>', `${DISCOURSE_COMPOSER('DRAFT from yesterday, that nobody else has seen so far', '<h1>DRAFT from yesterday</h1><p>DRAFT that nobody else has seen so far, and nobody will.</p><aside class="quote"><a href="/u/cleo">cleo</a> <a href="/t/which-gate-is-yours/7/2"><time>1d</time></a><p>DRAFT with a quotation</p></aside>')}</body>`),
    field: '.d-editor-input',
    begin: null,
    show(words) {
      document.querySelector('.d-editor-textarea-column').remove();
      document.querySelector('.d-editor-preview p').textContent = words;
    },
    authors: ['ben', 'cleo', 'ben']
  },
  {
    name: 'Stack Overflow, with a heading in the answer',
    address: 'https://overflow.example/questions/42/which-flour',
    html: pageOf('Which flour?', `<div class="container"><div id="content"><div id="question-header"><h1><a href="/questions/42/which-flour">Which flour?</a></h1></div><div id="mainbar">${THREAD}
<form id="post-form" class="post-form" action="/questions/42/answer/submit" method="post"><h2>Your Answer</h2><div id="post-editor" class="post-editor"><div class="wmd-container"><div class="wmd-button-bar"></div><textarea id="wmd-input" class="wmd-input"></textarea></div><div id="wmd-preview" class="wmd-preview s-prose js-wmd-preview"></div></div><button type="submit">Post Your Answer</button></form></div></div></div>`),
    field: '#wmd-input',
    begin: null,
    show(words) {
      document.querySelector('#wmd-preview').innerHTML = `<h1>${words}</h1>${`<p>${words}</p>`.repeat(20)}`;
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'dev.to, a new article with the tab "Preview"',
    address: 'https://articles.example/new',
    html: pageOf('New Post', '<div id="page-content"><main id="main-content"><form id="article-form" class="crayons-article-form" aria-label="Edit post"><div class="tabs"><button type="button">Edit</button><button type="button">Preview</button></div><div class="body"><textarea id="title"></textarea><textarea id="article_body_markdown"></textarea></div><button type="button">Publish</button></form></main></div>'),
    field: '#article_body_markdown',
    begin: null,
    show(words) {
      document.querySelector('.body').innerHTML = `<article class="crayons-article"><header><h1 class="spec-article__title">${words}</h1></header><div class="crayons-article__body">${`<p>${words}</p>`.repeat(20)}</div></article>`;
    },
    authors: []
  },
  {
    name: 'a new article in a form that no name gives away, with the tab "Preview"',
    address: 'https://articles.example/new',
    html: pageOf('New Post', '<main><form><div class="css-1"><button type="button">Edit</button><button type="button">Preview</button></div><div class="css-2"><textarea id="field"></textarea></div><button type="button">Publish</button></form></main>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-2').innerHTML = `<article><header><h1>${words}</h1></header><div>${`<p>${words}</p>`.repeat(20)}</div></article>`;
    },
    authors: []
  },
  {
    name: 'WordPress, a comment with a preview that is put above its form',
    address: 'https://blog.example/2026/11/how-to-answer/',
    html: pageOf('How to answer', `<div id="primary"><article id="post-7" class="post-7 post type-post status-publish hentry"><h1 class="entry-title">How to answer</h1><div class="entry-content">${TEXT}</div><div id="respond"><form id="commentform"><p class="comment-form-comment"><textarea id="comment"></textarea></p><p class="form-submit"><button>Post Comment</button></p></form></div></article></div>`),
    field: '#comment',
    begin: null,
    show(words) {
      document.querySelector('#commentform').insertAdjacentHTML('beforebegin', `<div><p>${words}</p></div>`);
    },
    authors: ['']
  },
  {
    name: 'WordPress, a draft whose blocks cannot be edited any more while one looks at it',
    address: 'https://blog.example/sandbox/how-to-answer/',
    html: pageOf('How to answer', '<div class="css-9"><h1 contenteditable="true" role="textbox">DRAFT of a title</h1><p contenteditable="true" role="document" id="field"></p><p contenteditable="true" role="document"></p></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('h1').removeAttribute('contenteditable');
      for (const block of document.querySelectorAll('[contenteditable]')) block.outerHTML = `<p>${`${words} `.repeat(20)}</p>`;
    },
    authors: []
  },
  {
    name: 'Reddit, a comment that is shown before it is sent',
    address: 'https://www.reddit.com/r/bread/comments/1abc/which_flour/',
    html: thread('<shreddit-composer><div slot="rte" contenteditable="true" id="field" role="textbox"></div><button>Comment</button></shreddit-composer>'),
    field: '#field',
    begin: null,
    show(words) {
      const reply = document.querySelector('#by-ada').cloneNode(true);
      reply.querySelector('.body').innerHTML = `<p>${words}</p>`;
      document.querySelector('shreddit-composer').replaceChildren(reply);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'Reddit as it was before, with the preview of an extension',
    address: 'https://old.reddit.com/r/bread/comments/1abc/which_flour/',
    html: thread('<form class="usertext cloneable"><div class="usertext-edit md-container"><div class="md"><textarea id="field"></textarea></div><div class="bottom-area"><button class="save">save</button></div></div></form>'),
    field: '#field',
    begin: null,
    show(words) {
      const reply = document.querySelector('#by-ada').cloneNode(true);
      reply.querySelector('.body').innerHTML = `<h1>${words}</h1>`;
      document.querySelector('.usertext-edit').append(Object.assign(document.createElement('div'), { className: 'RESDialogSmall livePreview' }));
      document.querySelector('.livePreview').append(reply);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'an unknown site, field and preview side by side in one box',
    address: 'https://flour.example/article',
    html: article('<div class="css-4"><div class="css-5 half"><textarea id="field"></textarea></div><div class="css-6 half"></div><button>Send</button></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-6').innerHTML = `<h2>${words}</h2><p>${words}</p>`;
    },
    authors: ['']
  },
  {
    name: 'an unknown site, field and preview side by side in the article itself',
    address: 'https://flour.example/article',
    html: article('<textarea id="field"></textarea><button>Send</button><div class="css-6"></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-6').innerHTML = `<p>${words}</p>`;
    },
    authors: ['']
  },
  {
    name: 'an unknown site, field and preview in two tabs, one of which is taken away',
    address: 'https://flour.example/article',
    html: article('<div class="css-4"><div class="css-7"><button>Write</button><button>Look</button></div><div class="css-8"><textarea id="field"></textarea></div></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-8').replaceChildren(Object.assign(document.createElement('p'), { textContent: words }));
    },
    authors: ['']
  },
  {
    name: 'an unknown site, field and preview in two tabs, one of which is hidden',
    address: 'https://flour.example/article',
    html: article('<div class="css-4"><div class="css-7"><a href="#write">Write</a><a href="#look">Look</a></div><div class="css-8"><textarea id="field"></textarea></div><div class="css-9" style="display: none"><p>Write something first, please, and then look at it here.</p></div></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-8').style.display = 'none';
      document.querySelector('.css-9').style.display = '';
      document.querySelector('.css-9').innerHTML = `<p>${words}</p>`;
    },
    authors: ['']
  },
  {
    name: 'an unknown site, an own answer that is edited in its place',
    address: 'https://flour.example/t/flour',
    html: thread('', `${THREAD}${reply('me', 'Mine is from the mill.', '<button class="edit">Edit</button>')}`),
    field: '#field',
    begin() {
      document.querySelector('#by-me .body').innerHTML = '<textarea id="field"></textarea><button>Save</button><button>Look</button>';
    },
    show(words) {
      document.querySelector('#by-me .body').innerHTML = `<p>${words}</p><button>Go on</button>`;
    },
    authors: ['ada', 'ben', 'me']
  },
  {
    name: 'an unknown site, where the field stands right between the words of others',
    address: 'https://flour.example/t/flour',
    html: thread('', `${reply('ada', 'Take a dark rye flour, and give the dough a night to rise.', '<textarea id="field"></textarea><button>Answer</button>')}${reply('ben', 'Wheat is fine, too, if you wait long enough for it.')}`),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('#field').replaceWith(Object.assign(document.createElement('div'), { textContent: words }));
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'an unknown site, where the draft takes the place of its field and looks like the posts around it',
    address: 'https://flour.example/t/flour',
    html: thread('', `${THREAD}<div class="reply"><textarea id="field"></textarea><button>Look</button></div>`),
    field: '#field',
    begin: null,
    show(words) {
      const card = document.querySelector('#by-ada').cloneNode(true);
      card.id = 'by-nobody';
      card.querySelector('time').outerHTML = '<a href="/t/flour#by-nobody"><time>now</time></a>';
      card.querySelector('.body').innerHTML = `<p>${words}</p>`;
      document.querySelector('#field').parentElement.replaceWith(card);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'an unknown site, where every key draws the draft beside its field as if it were a post',
    address: 'https://flour.example/t/flour',
    html: thread('<div class="css-3"><textarea id="field"></textarea><button>Answer</button></div>'),
    field: '#field',
    begin() {
      document.querySelector('#field').addEventListener('input', () => setTimeout(() => {
        const card = document.querySelector('#by-ada').cloneNode(true);
        card.id = 'by-nobody';
        card.querySelector('time').outerHTML = '<a href="/t/flour#by-nobody"><time>now</time></a>';
        card.querySelector('.body').innerHTML = '<p>DRAFT of an answer that nobody else may see, longer than most of the posts here.</p>';
        document.querySelector('#by-nobody')?.remove();
        document.querySelector('.css-3').after(card);
      }, 300));
    },
    show() {},
    authors: ['ada', 'ben']
  },
  {
    name: 'an unknown site, where a button at the top of the page shows the draft in another place',
    address: 'https://articles.example/new',
    html: pageOf('Your story', '<div class="css-1"><span>Not saved yet</span><button id="look">Look</button></div><div class="css-2"><div class="css-3"><textarea></textarea></div><div class="css-4"><textarea id="field"></textarea></div></div><div class="css-5"><div class="css-6"></div></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('#look').click();
      document.querySelector('.css-6').innerHTML = `<article><h1>${words}</h1><div>${`<p>${words}</p>`.repeat(20)}</div></article>`;
    },
    authors: []
  },
  {
    name: 'an unknown site that stands in one form, with a box to answer in',
    address: 'https://flour.example/t/flour.aspx',
    html: pageOf('Which flour?', `<form id="aspnetForm"><div class="menu"><a href="/">Home</a><a href="/groups">Groups</a></div><div class="content"><h1>Which flour?</h1><div class="thread">${THREAD}</div><div class="css-3"><textarea id="field"></textarea><input type="submit" value="Look"><div class="css-6"></div></div></div></form>`),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('.css-6').innerHTML = `<h2>${words}</h2><p>${words}</p>`;
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'a chat that lies over an article',
    address: 'https://flour.example/article',
    html: article('<div class="css-7" style="position: fixed; right: 0; bottom: 0; width: 300px; height: 400px"><div class="css-8"><a href="/u/clerk">clerk</a> <a href="/chat#1"><time>10:02</time></a><p>DRAFT, or what the clerk has said to nobody but you.</p></div><div class="css-9"><textarea id="field"></textarea><button>Send</button></div></div>'),
    field: '#field',
    begin: null,
    show(words) {
      const line = document.querySelector('.css-8').cloneNode(true);
      line.querySelector('p').textContent = words;
      document.querySelector('.css-8').after(line);
    },
    authors: [''],
    isPlaced: true
  },
  {
    name: 'a page that translates what one writes',
    address: 'https://flour.example/article',
    html: article('<div class="css-7"><div class="css-8"><textarea id="field"></textarea></div><button id="look">Translate</button></div><div class="css-9"></div>'),
    field: '#field',
    begin: null,
    show(words) {
      document.querySelector('#look').click();
      document.querySelector('.css-9').innerHTML = `<p>${words}</p>`;
    },
    authors: ['']
  },
  {
    name: 'a title that the page repeats in large letters while one writes it',
    address: 'https://flour.example/article',
    html: pageOf('Your story', `<main><article><h1>Untitled</h1><input id="field">${TEXT}</article></main>`),
    field: '#field',
    begin() {
      document.querySelector('#field').addEventListener('input', () => {
        document.querySelector('h1').textContent = 'DRAFT of a title';
      });
    },
    show(words) {
      document.querySelector('h1').innerHTML = `<span>${words}</span>`;
    },
    authors: ['']
  }
];

const WRITTEN = 'DRAFT of an answer that was there when the page was opened.';
/**
 * Every other way to make a field, and the copies that stand in for one. The words are there from the beginning; what
 * has data-field receives the keys.
 * @type {Record<string, string>}
 */
const FIELDS = {
  'an editable element for plain text': `<div data-field contenteditable="plaintext-only">${WRITTEN}</div>`,
  'a name in an editable element that can only be deleted as a whole': `<div data-field contenteditable><p>To <span contenteditable="false">DRAFT of a name</span> and nobody else</p></div>`,
  'an element that only says that it is a field': `<div data-field role="textbox" tabindex="0">${WRITTEN}</div>`,
  'words in the slot of an editable shadow root': `<open-field data-field><p>${WRITTEN}</p></open-field>`,
  'words in the slot of a shadow root that nobody can look into': `<closed-field data-field>${WRITTEN}</closed-field>`,
  'an element that a style makes editable': `<div data-field style="-webkit-user-modify: read-write"><p>${WRITTEN}</p></div>`,
  'an element that a style makes editable for plain text': `<div data-field style="-webkit-user-modify: read-write-plaintext-only">${WRITTEN}</div>`,
  'an element with an EditContext': `<div data-field class="context" tabindex="0">${WRITTEN}</div>`,
  'an EditContext whose words are drawn beside it': `<div style="position: relative"><div data-field class="context beside" tabindex="0" style="position: absolute; width: 9px; height: 18px; outline: 0"></div><div class="css-7"></div></div>`,
  'a copy in colour under a field whose own words are transparent': `<div style="position: relative"><pre aria-hidden="true" style="margin: 0">${WRITTEN}</pre><textarea data-field class="over">${WRITTEN}</textarea></div>`,
  'such a copy that does not say what it is': `<div style="position: relative"><div class="css-3">${WRITTEN}</div><textarea data-field class="over">${WRITTEN}</textarea></div>`,
  'a copy that gives a field its height': `<div style="display: grid"><textarea data-field style="grid-area: 1 / 1">${WRITTEN}</textarea><div style="grid-area: 1 / 1; visibility: hidden">${WRITTEN}</div></div>`
};
const FIELD_SCRIPT = `<style>.over { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; padding: 0; background: none; -webkit-text-fill-color: transparent }</style><script>
for (const mode of ['open', 'closed']) customElements.define(mode + '-field', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode }).innerHTML = '<div contenteditable="true"><slot></slot></div>'; } });
for (const element of document.querySelectorAll('.context')) {
  element.editContext = new EditContext({ text: element.textContent });
  const shown = element.matches('.beside') ? element.nextElementSibling : element;
  element.editContext.addEventListener('textupdate', () => { shown.textContent = element.editContext.text; });
}</script>`;
export const PUBLIC_WORDS = 'Everybody can read these words, and the field below them is empty for others.';
/** A discussion in which each answer has one of these fields below its words: its author is the kind of field. */
export const FIELD_PAGE = {
  address: 'https://fields.example/t/flour',
  html: thread(FIELD_SCRIPT, Object.entries(FIELDS).map(([name, field], i) => `<div class="reply" id="answer-${i}"><a class="author" href="/u/person-${i}">${name}</a> <a href="#answer-${i}"><time datetime="2026-11-03T09:14:00Z">3 Nov</time></a><div class="body"><p>${PUBLIC_WORDS}</p>${field}</div></div>`).join('\n')),
  authors: Object.keys(FIELDS)
};
/** A page that can be changed as a whole, like the window of an old editor. */
export const DESIGN_PAGE = { address: 'https://design.example/t/flour', html: thread('<script>document.designMode = "on"</script>', THREAD.replaceAll('<p>', '<p>DRAFT ')) };

/**
 * @typedef {object} OpenPage   somebody can write on it, but what comes in was written by others
 * @property {string} name
 * @property {string} address
 * @property {string} html
 * @property {() => void} change   what the page does some time after it was opened. Runs in the page
 * @property {string[]} authors   of the posts that a person finds there then
 */

const COMPOSER = '<div class="css-1"><textarea></textarea><button>Send</button></div>';
/** Its script puts what comes in later into the page. */
const later = (/** @type {string} */ html) => `<template>${html}</template>`;

/** @type {OpenPage[]} */
export const OPEN_PAGES = [
  {
    name: 'answers that fill an empty box beside a field',
    address: 'https://flour.example/t/flour',
    html: pageOf('Which flour?', `<div class="css-0"><h1>Which flour?</h1>${COMPOSER}<div class="css-2"></div></div>${later(THREAD)}`),
    change() {
      document.querySelector('.css-2').append(document.querySelector('template').content);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'answers that are put right below a field',
    address: 'https://flour.example/t/flour',
    html: pageOf('Which flour?', `<div class="css-0"><h1>Which flour?</h1>${COMPOSER}</div>${later(`<div class="css-2">${THREAD}</div>`)}`),
    change() {
      document.querySelector('.css-1').after(document.querySelector('template').content);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'a page that draws everything once more, its field and its answers',
    address: 'https://flour.example/t/flour',
    html: pageOf('Which flour?', `<div class="css-0">${COMPOSER}</div>${later(`${COMPOSER}<div class="css-2">${THREAD}</div>`)}`),
    change() {
      document.querySelector('.css-0').replaceChildren(document.querySelector('template').content);
    },
    authors: ['ada', 'ben']
  },
  {
    name: 'the next page of a site, in the place of one where somebody could write',
    address: 'https://flour.example/new',
    html: pageOf('New', `<div class="css-0">${COMPOSER}</div>${later(`<div class="css-3"><h1>How to answer</h1><article>${TEXT}</article></div>`)}`),
    change() {
      history.pushState({}, '', '/article');
      document.querySelector('.css-0').replaceChildren(document.querySelector('template').content);
    },
    authors: ['']
  },
  {
    name: 'an article below a field that only a script uses',
    address: 'https://flour.example/article',
    html: pageOf('How to answer', `<div class="css-0"><textarea style="position: absolute; left: -9999px"></textarea><div class="css-1"><h1>How to answer</h1><article>${TEXT}</article></div></div>`),
    change() {},
    authors: ['']
  },
  {
    name: 'an article with a box to answer in, whose hidden second half is opened',
    address: 'https://flour.example/article',
    html: pageOf('How to answer', `<main><h1>How to answer</h1><article>${TEXT}<div class="css-4" style="display: none">${TEXT}</div><form><textarea></textarea><button>Send</button></form></article></main>`),
    change() {
      document.querySelector('.css-4').style.display = '';
    },
    authors: ['']
  }
];
