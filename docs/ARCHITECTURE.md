# How ScrollCollector works (from 0.12.0)

The contract every module is built against. If code and this page disagree, one of them is a bug: fix it in the
same commit. Types and field meanings are in the code, where they are used; this page says why and where.

## 1. One idea

**Store facts. Compute everything else.**

What a post says, who wrote it and what the person did with it are facts. They are stored once, in one record,
together with a small vector: what the model understood. Everything that can change with a setting (matches,
topics, what is hidden) is computed when somebody looks. It is never written into a post.

- Changing a prompt means reading one short text and multiplying it with the stored vectors. There is no re-check
  job, no queue, no progress bar, nothing stale and nothing to repair.
- Saving a post writes that post. It never reads or writes the rest of the collection.
- The worker and the panel cannot disagree: both call the same functions on the same facts.

Rules that keep it that way (a review rejects a change that breaks one):

1. No strength, match, computed topic or "hidden" flag is ever stored.
2. The service worker is the only writer of the database, the settings and the keys. Everyone else reads.
3. Messages carry row numbers, not posts. (One exception: `RESTORE_POSTS`, from a file.)
4. A rule exists once. If two parts need it, it is a pure function in `lib/`.
5. No code and no model is ever downloaded. The only model that writes text is the one built into the browser.
6. Nothing is written into a web page, and nothing a person types there is ever read.

## 2. Budgets

`npm run perf` measures them in Chrome for Testing, the released version beside the new build. The times are also in
`scripts/perf/budgets.mjs`, for the browser tests: they fail when something takes two and a half times as long.

| What a person feels | Budget |
|---|---|
| Package to download | at most 24 MB |
| Memory with the model loaded and the panel open on 2,000 posts | at most 150 MB |
| Cold start until the first post is decided | at most 1 s |
| Saving 8 posts with 10,000 in the collection | at most 20 ms besides the model |
| Reading one 40-token post with the model | at most 25 ms |
| A changed prompt is applied to 10,000 posts | at most 150 ms |
| Opening the panel on 2,000 posts until the list is drawn | at most 500 ms |
| The same on 10,000 posts with 50 prompts | at most 1.5 s |
| One key typed in the search box, 10,000 posts | at most 16 ms of computing |
| One post arrives, changes or is marked, 10,000 posts | at most 16 ms of computing |
| The same with 50 prompts | at most 40 ms of computing |
| Nodes in the panel's page | at most 3,000 |

## 3. Map

```
lib/            pure or storage; no chrome.* except storage areas that are passed in
  engine/       the model: encoder.ts -> encoder.wasm, tokenizer, engine, subject.js (what a prompt is about), vectors
                (VectorTable), model.js (which one)
  matching/     matching.js (strength, bands, places), topics.js, ignore.js; calibration.js and topic-layer.js are fitted
  collection/   database.js (shape, reading), collection.js (every write), limits.js; older-data.js and import-v3.js for
                what 0.11.0 left
  settings/     settings.js (shape, defaults), changes.js (every change), secrets.js (keys)
  opinions/     opinion.js (one interface), browser.js, openai.js, jev.js; cloud.js, contacts.js, questions.js serve them
  previews/     from an image address to a small picture
  export/       JSON, CSV, HTML; reading a JSON file back
  sites.js  identity.js  text.js  messages.js
worker/         the service worker: app.js (what the parts share), one module per job
content/        the page reader: runs in web pages
panel/          the side panel: store.js (facts), view.js (what is shown), App.jsx, ui.jsx (controls), pages/ (the parts of
                a page are in a folder beside it), styles/
scripts/        build, manifest, packing the model, measuring, checks before a release
eval/           the judged sets, fitting and comparing (not shipped)
test/           *.test.js (Vitest, Node), browser/*.spec.js (Playwright, real Chrome with the built extension)
```

## 4. Data

**Posts**: IndexedDB `scrollcollector`, `lib/collection/database.js`. One record per post, the vector inside it.
Measured: reading 10,000 posts takes 146 ms with vectors inside and 103 ms with vectors kept in blocks of their
own; 43 ms at the limit are not worth a second store that must be kept in step. `row` is the name of a post
everywhere. Stores: `posts`, `previews` (row -> small picture), `removed` (names that must not come back), `notes`.
Chrome closes the database when the disk fails or is full; whoever needs it next opens it again (`Database`).

**Settings**: one object in `chrome.storage.local`, `lib/settings/settings.js`. Only choices are stored;
`readSettings()` completes and repairs whatever it is given. Every change is one of `lib/settings/changes.js`. A prompt
keeps the number of its colour for as long as it is there, wherever it stands in the list: people know it by that.

**Keys** of cloud services: `lib/settings/secrets.js`. The panel learns only whether one is set and how it ends.

**Collected or not.** `collected: true` once a post matched a collecting prompt, or while no prompt collects, or
when the person marked it. Possible matches are stored with `collected: false`. A post that matches nothing is
not stored, unless `rememberSkipped` is on. `worker/tidy.js` promotes posts a new prompt matches, forgets
uncollected ones after 14 days (counted anew when a file brings some back) or beyond the newest 2,000, and keeps the
collection within 10,000 (`limits.js`): posts that no prompt matches any more go first, then the oldest, never a
favourite or a kept one. It runs twice a day, when a full collection has grown, and a second after a change, so that the
panel shows the change first. It reads and compares 500 posts at a time: whatever else the worker is asked goes in between.

A possible match that nothing speaks for any more, after another wording or strictness, is seen nowhere. It goes half a day
after the last change, so that somebody who tries things out can go back. It stays for its 14 days when somebody was asked
about it: seen again, it would be asked about again.

**The same post.** Its key is its address on its site (`lib/identity.js`). Without one it is known by its author and the
first 400 characters of its words, and two texts are the same when one is the beginning of the other. Once its address is
known, the stored post gets it. A Facebook post with a photo is named by the photo on one page and by its own address on
another; it is found under both (`alias`). A longer text replaces the stored one, and so does one that its author has
corrected. The names of the last 5,000 removed posts are remembered, so that no page brings them back.

**What 0.11.0 left.** Its settings and posts come over at the first start, in one transaction. Its list stays for 30 days,
in case something is missing or the person goes back to it. What is removed here leaves that list too, and what the old
version collects in the meantime comes over (`tendOlderData`). Its databases can be made again and are deleted at once.

## 5. The model: `lib/engine/`

One model, `MongoDB/mdbr-leaf-mt`, chosen by a pre-registered comparison (docs/team/engineering-goals.md, ENG-4).
There is no model setting. `encoder.wasm` is a 6 KB BERT encoder with 8-bit weights and relaxed SIMD, written for
this. It runs inside the service worker; the model file is streamed into its memory once. When Chrome stops the
worker the memory is gone; starting again takes a fraction of a second. No offscreen document, no threads.

The model reads English. `Reading.familiar` says whether it knows enough of a text's words; names are unknown words too,
so half of them are enough when one is a common English one, and fewer in a title without a sign of another language. For
other languages "alike" often only means "the same language", so such a post is never more than a possible match. A
prompt only has to be in Latin letters: it is short, and often a list of names. So a prompt in another language usually
counts, and still finds little. The Prompts page says so by a rule of its own, which asks Chrome for the language and the
model for one longer word it knows (`Reading.knowsLongWord`), and decides nothing (`panel/prompts/language.js`).

A prompt is read without what only asks for it (`subject.js`): "Find me posts about X!" is read as X. Such words and marks
make every post look more alike to the prompt than the match lines expect.

`READING` in `engine.js` names the model and the way a text is read. Whoever changes either raises it: the stored posts
are then read again in the background, and the evaluation reads its sets again.

## 6. Matching: `lib/matching/matching.js`

`strength` (0 to 1) is a fixed curve over the cosine of post and prompt; 0.5 is the match line of the balanced
setting. A post is a **match**, a **possible match** or **nothing** to a prompt (`BAND`, `LINES`). A second
opinion about exactly these words replaces the model's strength. `placeOf()` says where a post is listed.

Topics are labels from a fixed list. They filter; they never decide what is collected. No surface says how
accurate they are (DEC-9).

## 7. The worker

`main.js` adds the listeners at once, `app.js` opens settings and collection (`app.ready`) and holds what the
parts share. Every module exports one `create…(app)`.

- `router.js`: who may ask what. Pages may send three messages, the panel all the others.
- `collect.js`: check, look up and read the posts of a message, then decide and store them together, by the settings of
  that moment. The site comes from the sender.
- `prompts.js`: what the model read from the prompts, kept in a note where the panel finds it.
- `settings.js`: applies a change; the new prompt is read before anybody hears of it.
- `pages.js`: where the page reader runs: default sites from the manifest, added sites once Chrome allows them. The first
  start after an installation, an update or switching the extension on also reaches the tabs that are open already.
- `posts.js`: what the person does to posts. Every mark and every removal can be taken back for ten seconds, with all that
  came with it: a possible match that became a favourite is a possible match again.
- `opinions.js`, `previews.js`, `tidy.js`, `status.js`, `model.js`.

Chrome may stop the worker at any time. So nothing waits only in memory that matters: unread posts and the open questions
for Chrome's model are found again from the facts at the next start. Questions for a cloud service are not looked for again
(section 10). Work no event waits for runs inside `app.keepAwake()`.

After a start the posts of open pages go first; tidying and open questions follow two seconds later. A model that does not
start is tried again after five seconds, not for every post, and at once when somebody asks for it. The status says when
posts cannot be stored.

What somebody does in the panel goes first: while one of its commands is under way, no post is read by the model
(`model.giveWayTo()`). So a click takes as long as the reading of one post, also while somebody scrolls fast.

After an update the new worker takes over at once, and its file has a name of its own for every version: with one name for
all, Chrome went on running the old code after an unpacked update.

## 8. Pages: `content/`

One table of sites (`content/sites/*.js`, the shape is in `content/site.js`), one watcher, one text reader.

- **When.** A post's text is taken when it appears in the page. It is sent once at least half of the post, or half
  of the window, has been visible in a visible tab. A feed that drops posts from the page while scrolling loses
  nothing that was visible. A post nobody scrolled to is never sent.
- **What.** Only what others can read: never a text box, a draft, a form field, or anything inside
  `[contenteditable]`; no button labels, no counters; emoji images as their `alt`; the author apart from the text;
  a quoted post as a quote with its author.
- **Which.** Exactly one post per card with its own address and author. A comment is never the post it is under.
- **Again.** When a prompt or an ignore list changes, pages offer the posts again that were refused and are still
  there (`PAGE_STATE.offerAgain`), so a new prompt finds what is on the open page.
- **Trouble.** A page of a known site that shows posts none of which can be read says so once (`PAGE_TROUBLE`).
- A newer copy of the reader (after an update) replaces the older one in the same page.

## 9. The panel

`store.js` reads all posts once and then only the rows the worker names; what has arrived meanwhile is taken in together.
`view.js` computes what is shown in two steps: `study()` (matches, topics, places, authors, order; when facts change) and
`arrange()` (filters and words; one pass). `study()` takes the last study over and only looks at the posts that have
changed since; a new prompt costs one comparison with every post. test/panel-keeps-up.test.js plays long random sequences,
and after every step the panel has to know exactly what one knows that is opened at that moment.

Every number beside a filter is the length of the list it opens, and is counted when a page shows it. Pages are Preact
components; the list keeps only the visible cards in the page. Changes are messages to the worker; what cannot be done
comes back as a sentence. A page, a part of the settings or a card that cannot be drawn takes nothing else with it (`Guard`).

First run: the panel says what is read, where it stays, and what is never done. No page is read before "Start". After an
update that reads or keeps something differently, `WhatChanged.jsx` stands above the pages until it was read
(`settings.hasNews`), and nothing new begins before that.

## 10. Second opinions: `lib/opinions/`, `worker/opinions.js`

Only possible matches are asked about, after they are stored, one at a time. The open questions follow from the
facts: a possible match of a collecting prompt without an answer to that prompt's words.

- `browser`: Chrome's built-in model, on the device, used by itself once Chrome has it (the newest 200 questions, which
  are looked for in portions, newest posts first).
- `openai`, `jev`: only if the person switched that service on and Chrome was allowed to contact it, one of them, never
  as a chain (DEC-5), at most `perDay` a day, never a picture. It is asked about posts that came after the last change of
  the settings and about no other, not even after a restart. E-mail addresses and phone numbers that are recognised in the
  text are blanked before it is sent; what is stored on the device stays as it was written. Unless the person sends the
  author too, the names that a page reader puts into a text (whom a post quotes, whose repository it is) are left out.

An answer near one half means "not sure": the post stays a possible match.

## 11. Previews: `lib/previews/`, `worker/previews.js`

When a post is collected its picture is fetched once from the site's own picture server, without cookies or
referrer, made small (at most 32 KB) and stored. The address is not stored. Pictures never leave the device. Nothing is
fetched where Chrome does not allow it: such a request would tell the server which extension asks.
