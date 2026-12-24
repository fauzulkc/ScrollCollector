# What became of the old tests

Version 0.11.0 had 842 unit tests (`test/`), 42 browser tests (`e2e/`) and 18 more in `test.mjs`. Version 0.12.0 was
written anew, and so were its tests. This list says what became of every rule that the old tests protected, so that
none gets lost without anybody noticing.

- **Kept**: the rule still applies, and a new test protects it. Behind each rule stands the file: `worker` is
  `test/worker.test.js`, `posts.spec` is `test/browser/posts.spec.js`.
- **Gone**: what the old test checked does not exist any more.
- **Open**: the rule still applies, but no test protects it yet, or not all of it.

| | tests | kept | gone | open |
|---|--:|--:|--:|--:|
| unit tests | 842 | 443 | 391 | 8 |
| browser tests | 42 | 35 | 3 | 4 |
| `test.mjs` | 18 | 6 | 12 |  |

## Open

1. **Settings nobody has touched follow the defaults of a later version, also for people who come from 0.11.0.** Not true yet. The worker stores only what a person has chosen (`settings`, `worker`), but the import writes all defaults of today into the storage (`lib/collection/import-v3.js`). Old tests: `migrations`.
2. **A browser that never says whether its own model is there holds nothing up.** Partly true. Posts are collected meanwhile, but second opinions wait: `lib/opinions/browser.js` sets no limit for this answer. Old tests: `cascade`, `provider-nano`.
3. **A prompt that only sorts says so, in the row of filters and on a card.** True (`panel/posts/Filters.jsx`, `Card.jsx`), but no test looks. Old tests: `ui-sidepanel`.
4. **A question stays open when posts arrive, and still means the posts it named.** True (`panel/pages/PostsPage.jsx`), but no test looks. Old tests: `ui-sidepanel`, `ui.spec`.
5. **A screen reader reads the messages of the panel out, and a button closes them.** True (`panel/ui.jsx`), but no test looks. Old tests: `ui-toast`.
6. **The panel says when the model does not work.** True (`panel/App.jsx`), but only the report of the worker has a test (`worker`). Old tests: `badge.spec`.
7. **The model gives the same numbers in the browser as in Node.** True: on 24 December 2026 the 49 texts of `test/fixtures/reference/` gave the same bytes in Chrome. The tests in `engine` run in Node only. Old tests: `parity.spec`.
8. **A script in a web page cannot read settings and keys.** True: on 24 December 2026 Chrome refused it. `worker` only checks that Chrome is asked to. Old tests: `security.spec`.

And one thing that 0.11.0 did without a test: it recognised a post by the first part of its words. Facebook shows long
posts without a picture cut and without their address, and in full when somebody opens them. 0.12.0 stores such a post
twice when it was not unfolded before it was opened.

## What is gone, and why

| | tests | |
|---|--:|---|
| Several models | 133 | Loading, choosing, unloading and combining models in a hidden page. There is one model now. It is in the package, and the worker runs it. |
| Stored decisions | 70 | Decisions that were stored, and what kept them up to date: jobs, caches, counters. What matches is now worked out when somebody looks (`ARCHITECTURE.md`, section 1). |
| The old panel | 56 | Parts of the old panel and of the old page reader that have no successor. |
| Word rules | 52 | Lists of words that stood in when the model did not work. Without the model nothing is guessed now. |
| Long questions | 50 | Questions to other models about many things at once, with numbers as answers. Now it is one question about one prompt, and the answer is yes, no or unsure. |
| Labels as prompts | 45 | Labels that were prompts at the same time, a main prompt beside them, and labels that a model invented. Now a prompt is a prompt and a topic is a topic. |

## Unit tests

| old file | tests | kept | gone | open | what still applies, and the file that tests it | what is gone |
|---|--:|--:|--:|---|---|---|
| `integration` | 7 | 7 |  |  | `pages-social`: the posts of YouTube, Facebook, LinkedIn, X and Instagram are read<br>`pages-core`: the stories of Medium<br>`pages-everywhere`: the posts of a site the reader does not know |  |
| `bg-router` | 7 | 5 | 2 |  | `router`: a page can only offer posts, everything else is for the panel; what does not exist is not heard; failures are said in words a person understands; no answer before settings and collection are open<br>`worker`: settings and keys are closed to scripts in web pages | Several models: messages to the hidden page |
| `budget` | 7 | 7 |  |  | `opinions-worker`: at most 30 questions a minute and as many a day as the person allows, whatever happens to the worker, from midnight on again; one at a time; none when none are allowed |  |
| `cache` | 8 |  | 8 |  |  | Stored decisions: a cache of answers (an answer is stored with its post now) |
| `cascade` | 49 | 29 | 19 | 1 (no. 2) | `opinions-worker`: a second opinion is asked only for possible matches of prompts that collect; yes collects, no ends the match; nothing is sent without choice, key, permission and a limit, and the state says why; stored posts are never sent; the author only when the person says so; failures are shown and sending pauses<br>`opinions`: a time limit for each model; three possible answers<br>`worker`: every post of a message gets its answer; without a prompt that collects everything is collected; without the model nothing is guessed, the page offers the post again; the model is loaded once<br>`matching`: three settings from fewer to more matches; an answer counts for the words of its prompt<br>`view`: who decided is shown<br>`engine`: a post without words matches nothing<br>`topics`: a post that fits no topic has none<br>`settings`: what is missing gets its default | Long questions: questions about labels; the packet that went from step to step; time measurements<br>Word rules: a filter for noise; a model that can be switched off; "when unsure, skip" (such a post is a possible match now)<br>Stored decisions: the cache of answers |
| `confidence` | 9 |  | 9 |  |  | Long questions: formulas for how sure an answer with probabilities is |
| `content-config` | 19 | 17 | 2 |  | `pages-core`: nothing is read before the worker allows it, while paused or on a site that is switched off; a worker that is busy is asked again, more and more rarely; refused posts are offered again when prompts change; one reader for each page<br>`pages-core.spec`: nothing is written into the page<br>`sites`: which switch counts for which host<br>`pages-registration`: after an update open pages get a new reader | The old panel: marks in the page for developers; a message that asks whether the reader is there |
| `content-identity` | 26 | 26 |  |  | `pages-social`: what one post is on LinkedIn, X, Facebook and YouTube: its number and address, its author, its words without comments, buttons and neighbours, reposts, quotes, ads, job offers<br>`pages-social.spec`: the number of a LinkedIn post that only the page itself can see<br>`pages-core`: a post is sent once, and again when it is unfolded; an element that is used again holds a new post; Hacker News and Medium<br>`pages-core.spec`: an unfolded post is stored once, with its whole text<br>`pages-everywhere`: posts that come later; what a post is on any other site, and which address belongs to it<br>`collection`: words are stored exactly as they are written |  |
| `decision-runtime` | 13 | 8 | 5 |  | `opinions-worker`: nothing leaves the computer unless the person says so; a failure is shown; a service is tried out with an invented post; Chrome's model is used as soon as it is there<br>`secrets`: keys are taken out of error texts<br>`worker`: the model is loaded when it is needed<br>`panel-settings`: the download of Chrome's model is followed<br>`router`: pages cannot give commands | Several models: which model is active, changing it, unloading it<br>The old panel: the page with diagnostics |
| `decision-state` | 15 | 11 | 4 |  | `text`: fancy letters, capitals, spaces and invisible characters do not matter; a long text is cut between words and never through an emoji; the fingerprint of a text never changes<br>`import-v3`: lines like "Post by …" are taken out of old posts; new ones have none | Several models: links and emoji taken out for the old model<br>Stored decisions: fingerprints of all settings, and the record around a text |
| `embedding-cache` | 9 |  | 9 |  |  | Stored decisions: a second database for what the model had read (that is stored with the post now) |
| `engine-status` | 14 | 5 | 9 |  | `opinions-worker`: a failure of a service is shown, and a success ends it<br>`worker`: a model that does not work is reported; several changes reach the panel together; a closed panel is no failure | The old panel: the coloured badge with the state of the model, and counters |
| `escalation-deadline` | 2 | 1 | 1 |  | `opinions-worker`: posts are stored while a model takes its time | Labels as prompts: words a model added to a prompt |
| `export` | 17 | 10 | 7 |  | `export-files`: a table that every spreadsheet reads and nothing in it is calculated; a file with every fact that can be read back; a page in which the words of a post stay words; a file name with the day | Stored decisions: columns with decisions and percentages, and their older forms<br>The old panel: colours of labels, a script in the saved page, headlines cut out of a post |
| `handlers` | 16 | 9 | 7 |  | `worker`: posts are decided by the prompts of the moment they are stored; pages hear of changes; posts are marked, removed and brought back; a failed import deletes nothing and is tried again<br>`secrets`: the panel never sees a key<br>`changes`: sites, topics and ignore lists<br>`router`: posts come from pages only<br>`panel-posts`: favourites and posts that are kept stay when a list is removed<br>`import-v3`: an update keeps everything and happens once | Labels as prompts: words a model added to the prompt; a switch beside the prompt<br>The old panel: one message with the whole state; the time a pause began |
| `http` | 29 | 25 | 4 |  | `opinions`: what is sent; what every refusal of a service means; no answer after 10 seconds, no connection, no usable answer; nothing that is said contains the key; a pause is as long as the service asks<br>`opinions-worker`: a question is asked again after a short pause, and dropped for a long one; the state says what is missing | Long questions: a browser that cannot send anything; calls that are never repeated; statistics of calls; a second way to read settings |
| `ingest-config-race` | 10 | 7 | 3 |  | `worker`: a change of prompts or ignore lists while posts are being read counts for them; a post that two tabs show is stored once | Labels as prompts: labels that disappear meanwhile; deciding again and again (posts are decided once, when they are stored) |
| `ingest` | 26 | 19 | 7 |  | `worker`: posts of many tabs at once are all stored; what does not match, is ignored or comes during a pause is not; nothing is read twice; without the model posts wait, also after a restart<br>`collection`: the whole text replaces the beginning and is never glued to it; a post under two keys is stored once, two posts with the same words twice<br>`ignore`: ignored words are whole words<br>`view`: a prompt never deletes a stored post<br>`tidy`: work in the background never undoes what the person chose<br>`import-v3`: old posts are recognised when a page shows them again; several posts under one address are taken apart | Labels as prompts: labels a model invented<br>Stored decisions: the log of refused posts, the queue and its copy, labelling again while the computer is idle |
| `integration-seams` | 15 | 13 | 2 |  | `pages-social.spec`: a feed becomes posts, from the page to the collection<br>`pages-core.spec`: a post that does not match is not stored, and is when a new prompt wants it<br>`pages-core`: a pause, and what happens after it<br>`import-v3`: the update happens once, and old posts are recognised<br>`sites`: how a host may be typed; twitter.com is x.com<br>`worker`: ignored sites<br>`changes`: second opinions are set part by part, and wrong values are refused<br>`opinions-worker`: a key is stored and never repeated<br>`router`: who may send what, the panel in a tab included | Word rules: the numbers they needed<br>Labels as prompts: words a model added to a prompt |
| `lenses-cascade` | 51 | 32 | 19 |  | `matching`: every prompt that collects can collect a post on its own; one that only sorts or is switched off cannot; the lines between match, possible match and nothing<br>`worker`: without a prompt that collects everything is collected; what matches nothing is not; pages offer posts again after every change that can matter, and only then<br>`view`: collected posts that match no more move out of the list<br>`settings`: a prompt collects unless it says otherwise<br>`opinions-worker`: only possible matches of prompts that collect are asked about, never stored posts, and only one service | Labels as prompts: their scores, the score of a main prompt, a new name that decided everything again<br>Word rules: their scores<br>Long questions: ten prompts in one question |
| `lenses-migration-guard` | 5 | 4 | 1 |  | `import-v3`: an update does not change what is collected | Stored decisions: posts marked for a new score |
| `lenses-pipeline` | 19 | 9 | 10 |  | `tidy`: a new or changed prompt finds posts that were seen before<br>`worker`: the switch "collects" counts at once<br>`import-v3`: which old labels become prompts, and that a choice of the person stays | Labels as prompts: replacing all labels at once<br>Stored decisions: jobs that added scores to stored posts |
| `lenses-system1` | 7 |  | 7 |  |  | Labels as prompts: the proof that both kinds of prompts are compared in the same way (there is one kind now, and a post is read once for all prompts) |
| `lenses` | 36 | 32 | 4 |  | `matching`: the lines, and the same answer in worker and panel; which prompts decide; the number beside a prompt<br>`view`: prompts stand in the order of the person<br>`settings`: defaults for what a prompt does not say<br>`import-v3`: which old labels become prompts, and with which words | Labels as prompts: the main prompt and its place; the colour of a label |
| `local-system1` | 31 | 7 | 24 |  | `worker`: the model is loaded once, when it is needed; when it fails, the page offers the posts again<br>`start.spec`: the model is there again after Chrome has stopped the worker<br>`engine`: model, lines and topics belong together<br>`router`: pages cannot use the model | Several models: loading in steps, time limits, batches, switching, unloading, statistics |
| `migrations` | 37 | 32 | 4 | 1 (no. 1) | `identity`: which addresses are one post on every known site, and which are not<br>`import-v3`: everything comes over once; choices of the person stay; damaged data does no harm; which labels become prompts<br>`settings`: nobody can change the defaults by accident; what is missing gets its default; services need https, except on this computer<br>`changes`: unknown settings and values are refused | Stored decisions: numbers for entries without one, labels that came with a prompt, the number of the storage format |
| `model-fetch` | 3 | 1 | 2 |  | `engine`: the model file is the recorded one | Several models: the progress of loading a file |
| `offscreen-client` | 10 |  | 10 |  |  | Several models: the hidden page |
| `provider-jev` | 18 | 16 | 2 |  | `opinions`: what Jev is sent, where, and what its answers and refusals mean; no error contains the key<br>`opinions-worker`: nothing without a key; pauses and what ends them; trying it out; only possible matches are sent | Long questions: choosing one of many labels |
| `provider-nano` | 27 | 19 | 7 | 1 (no. 2) | `opinions`: whether Chrome's model can be used, and in which language and form it is asked; every post is forgotten before the next one; shorter posts when one is too long; time limits; an end when nobody wants the answer any more<br>`panel-settings`: the download is shown and followed; what a test found out<br>`opinions-worker`: trying it out with an invented post | Several models: names older versions of Chrome used; remembering for ten seconds what Chrome said; two sessions at a time<br>Labels as prompts: texts a model wrote for prompts and labels |
| `provider-openai` | 18 | 13 | 5 |  | `opinions`: what OpenAI is sent, where, and what its answers mean; models that cannot choose how long they think; no error contains the key<br>`opinions-worker`: nothing without a key; pauses; trying it out; only possible matches are sent | Long questions: costs; a second way to ask for services that cannot answer in a fixed form |
| `questions` | 22 | 3 | 19 |  | `matching`: a prompt is compared as it was written<br>`opinions`: a post cannot break out of its quotation marks<br>`changes`: a prompt without words is refused | Several models: "show me posts about …" taken off a prompt. Measured with the new model it is no help: prompts that people wrote as requests find a little less without it<br>Long questions: questions about labels, and rules for their wording |
| `redecide` | 28 | 12 | 16 |  | `view`: what matches no more leaves the list and comes back; favourites and kept posts stay; a prompt that is switched off hides nothing<br>`worker`: pages hear of a change when it is made; the choice of the person stays; removed posts stay away; a text that has grown is not judged by its beginning; without a prompt everything is collected<br>`store`: a prompt counts at once<br>`tidy`: when the model fails, nothing changes<br>`panel-posts`: favourites stay when a list is removed | Stored decisions: the job that decided all stored posts again: its queue, its scopes, its progress |
| `refine` | 19 | 2 | 17 |  | `view`: favourites and kept posts stay<br>`worker`: a removed post does not come back | Several models: a second model that read everything again while the computer was idle |
| `rules-normalize` | 44 | 6 | 38 |  | `text`: words are found in fancy letters, with invisible characters, and only as whole words | Word rules: scores from lists of words, lists a model wrote for a prompt, the filter for noise. How well the new model keeps such posts apart is measured with the judged posts in `eval/`<br>Labels as prompts: labels from single words, and invented ones |
| `schema-builder` | 10 | 3 | 7 |  | `opinions`: the question holds post and author as data that cannot end their own quotation | Long questions: answers as a form with a field for every label |
| `secrets` | 7 | 7 |  |  | `secrets`: a key is stored, described by its ending and removed; what is no key is refused without repeating it; damaged storage is no key; errors lose keys, other texts stay |  |
| `system1-math` | 39 | 1 | 38 |  | `topics`: no topic when none fits | Several models: the arithmetic of the old models: pieces of a text, comparison posts, scales. The new arithmetic has its own proof in `vectors` and `matching` |
| `system1-scorer` | 12 | 3 | 9 |  | `worker`: a failure of the model is not the end: it is tried again<br>`engine`: model, lines and topics belong together | Several models: how the old models were called, and a second one |
| `ui-decision-info` | 9 | 1 | 8 |  | `view`: who decided | Stored decisions: a tooltip with the steps, numbers and times of a decision |
| `ui-diagnostics` | 10 |  | 10 |  |  | The old panel: the page with diagnostics |
| `ui-engine-badge` | 10 |  | 10 |  |  | The old panel: the coloured badge with the state of the model |
| `ui-intelligence` | 30 | 22 | 8 |  | `panel-settings`: words for every state of Chrome's model and of a service; values are checked before they are saved; Chrome is asked for the address of a service; a key is never shown again; what a test found out<br>`opinions`: the download starts inside the click, tells how far it is, and says why it failed<br>`changes`: second opinions are set part by part; there are no other services<br>`secrets`: what is no key is refused without repeating it<br>`opinions-worker`: no cloud service at first<br>`store`: the person reads why something was refused | Several models: state, choice and thresholds of the old model; reading again while the computer is idle |
| `ui-sidepanel` | 33 | 17 | 13 | 3 (no. 3, 4) | `panel-prompts`: words are saved with a key or a button, never while somebody types; the page says which prompts decide what is collected, also when none does<br>`controls.spec`: open menus and typed text survive a change; a pause is shown<br>`posts.spec`: shortcuts do nothing while somebody types; posts that match no more are below the list; the number beside a filter is the length of its list<br>`view`: authors under their names; prompts in the order of the person<br>`panel-settings`: a site that cannot be read is refused beside the box<br>`export-page`: the list is saved as it is shown; nothing to save without posts<br>`store`: the panel believes the worker only | The old panel: badge and progress bar, chips, arrow keys that changed a post, messages sent by the worker, text turned into HTML by hand |
| `ui-toast` | 9 | 2 | 5 | 2 (no. 5) | `store`: messages go away by themselves, and there are never more than three | The old panel: kinds of messages, messages that replace each other |

## Browser tests

| old file | tests | kept | gone | open | what still applies, and the file that tests it | what is gone |
|---|--:|--:|--:|---|---|---|
| `badge.spec` | 3 | 1 | 1 | 1 (no. 6) | `opinions-worker`: a refused key is said, a working one ends that | Several models: changing the model |
| `cascade.spec` | 2 | 2 |  |  | `opinions-worker`: only possible matches are sent; a failure is shown once and collecting goes on |  |
| `controls.spec` | 5 | 5 |  |  | `controls.spec`: pause and go on; the chosen colours come back<br>`settings.spec`: ignore lists<br>`posts.spec`: favourite, remove, choose a topic; the list with the keyboard alone |  |
| `escalation.spec` | 5 | 5 |  |  | `opinions-worker`: nothing is sent before the person allows it; limits, pauses and failures |  |
| `exports.spec` | 1 | 1 |  |  | `export.spec`: all three kinds of files |  |
| `integrity.spec` | 2 | 2 |  |  | `pages-core.spec`: every post once, and once more when it is unfolded |  |
| `lenses-collect.spec` | 4 | 4 |  |  | `worker`: which prompts decide what is collected |  |
| `migration.spec` | 1 | 1 |  |  | `upgrade.spec`: an old profile, updated in the browser |  |
| `nano.spec` | 2 | 2 |  |  | `panel-settings`: the download of Chrome's model, and when it fails |  |
| `parity.spec` | 1 |  |  | 1 (no. 7) |  |  |
| `prompt.spec` | 2 | 2 |  |  | `matching`: the bundled model tells posts apart<br>`pages-core.spec`: a new prompt collects what is still on the page |  |
| `refine.spec` | 1 |  | 1 |  |  | Several models: the second model that read everything again |
| `s1.spec` | 1 | 1 |  |  | `start.spec`: the model works in the packaged extension |  |
| `security.spec` | 3 | 2 |  | 1 (no. 8) | `settings.spec`: a key is never seen again<br>`store`: the panel believes the worker only |  |
| `spike.spec` | 1 |  | 1 |  |  | Several models: a look at what Chrome could do then |
| `startup.spec` | 2 | 2 |  |  | `upgrade.spec`: an update in the browser<br>`pages-social.spec`: a LinkedIn feed from the page to the panel |  |
| `tags.spec` | 2 | 2 |  |  | `topics`: the topic of a post, and none when none fits |  |
| `ui.spec` | 4 | 3 |  | 1 (no. 4) | `settings.spec`: services and keys<br>`export-page`: saving |  |

## test.mjs

| old file | tests | kept | gone | open | what still applies, and the file that tests it | what is gone |
|---|--:|--:|--:|---|---|---|
| `test.mjs` | 18 | 6 | 12 |  | `opinions`: contacts are taken out of what a cloud service gets<br>`ignore`: ignored people, words, sites and links<br>`view`: search<br>`worker`: changes at the same moment all count, and one that fails stops none | Word rules: their scores; texts and labels written by a model |
