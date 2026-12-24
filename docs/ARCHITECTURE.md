# How ScrollCollector works (from 0.12.0)

This is the contract every module is built against. If code and this page disagree, one of them is a
bug: fix it in the same commit.

## 1. One idea

**Store facts. Compute everything else.**

A post's text, author, link and time never change. They are stored once, together with one small
vector that says what the text means. Everything a person can change (prompts, topics, strictness,
ignore lists) is applied by computation when something is looked at. It is never written into posts.

What follows from that:

- Changing a prompt means embedding one short text and multiplying it with the stored vectors. There
  is no re-check job, no queue, no progress bar, nothing stale and nothing to repair.
- Saving a post writes that post. It never reads or writes the rest of the collection.
- The worker and the panel cannot disagree, because both call the same functions on the same facts.

Rules that keep it that way (review rejects a change that breaks one):

1. No score, match, band, computed topic or "hidden" flag is ever stored on a post.
2. The service worker is the only writer of the database and of the settings. Everyone reads.
3. Messages carry row numbers, never posts and never the collection.
4. A rule exists once. If the worker and the panel both need it, it is a pure function in `lib/`.
5. Nothing is downloaded at runtime. The only generative model is the one built into the browser.

## 2. Budgets

Measured by `npm run perf` in Chrome for Testing on the owner's machine, 0.11.0 beside the new build.
A change that breaks a budget does not land.

| What a person feels | Budget |
|---|---|
| Package to download | at most 24 MB |
| Extension memory with the model loaded and the panel open on 2,000 posts | at most 150 MB |
| Cold start until the first post is decided | at most 1 s |
| Saving 8 posts, 10,000 in the collection | at most 20 ms besides the model |
| Reading one 40-token post with the model | at most 25 ms |
| Prompt edited until the list is right, 10,000 posts | at most 150 ms |
| Panel opened until the first posts show, 10,000 posts | at most 500 ms |
| A key pressed in search, 10,000 posts | at most 16 ms |
| Page elements in the panel, any collection size | at most 3,000 |

## 3. The facts

### 3.1 The collection: IndexedDB database `scrollcollector`, version 1

`posts`, key `row` (auto-increment integer, never reused), indexes `byKey` (unique) on `key` and
`byContent` on `contentKey`:

```js
/**
 * @typedef {object} Post
 * @property {number} row
 * @property {string} key          identity on its site: 'li:…', 'x:…', 'yt:…', 'fb:…', 'ig:…', 'gh:…', 'md:…', 'hn:…', 'u:<canonical url>', 'h:<site>:<hash>'
 * @property {string} contentKey   fingerprint of folded text + folded author: the same post under another identity
 * @property {string} site         host without 'www.', x.com for twitter.com
 * @property {string} url          permalink, '' when unknown
 * @property {string} author       '' when unknown
 * @property {string} authorUrl    '' when unknown
 * @property {string} text         at most MAXIMUM_TEXT (4,000) characters
 * @property {number} at           when it was first seen, ms
 * @property {boolean} ad          the site marked it as promoted
 * @property {boolean} collected   it has been part of the collection: never removed on its own unless the limit is reached
 * @property {boolean} favourite   the person's choice
 * @property {string|null} topic   the topic id the person chose; null = computed
 * @property {boolean} kept        the person said "keep this": never hidden by a prompt
 * @property {Record<string, Answer>} answers  second opinions by prompt fingerprint
 */
/** @typedef {{ probability: number, by: 'browser'|'openai'|'jev', at: number }} Answer */
```

`vectors`, key = segment number (`row >> 8`), value `{ model: string, data: Int8Array }` with
`256 * DIMENSIONS` numbers; row `r` sits at `(r & 255) * DIMENSIONS`. All zeros = not read by the
model yet. A segment whose `model` is not the shipped model is read again in the background, newest
first; the import from 0.11.0 and a future model change use this one mechanism.

`removed`, key = post key, value `{ at, contentKey }`: posts the person deleted, so they do not come
back. Newest 5,000.

`previews`, key = row, value = Blob: the small preview image (DEC-7).

`notes`, small keyed values: `promptVectors` (`{ [fingerprint]: Float32Array }`), `imported`, `revision`.

### 3.2 Settings: chrome.storage.local key `settings`, version 4

```js
/**
 * @typedef {object} Settings
 * @property {4} version
 * @property {boolean} paused
 * @property {Prompt[]} prompts           what the person is looking for, in their order
 * @property {Topic[]} topics             labels only; a topic never decides what is collected
 * @property {'fewer'|'balanced'|'more'} strictness
 * @property {{ host: string, enabled: boolean }[]} sites   the default sites and the person's own
 * @property {{ authors: string[], sites: string[], topics: string[], words: string[], links: string[] }} ignored
 * @property {boolean} collectAds
 * @property {boolean} rememberSkipped    keep recent posts that matched nothing, so a new prompt can find them
 * @property {{ browser: boolean, cloud: 'none'|'openai'|'jev', sendAuthor: boolean, perMinute: number, perDay: number, openai: object, jev: object }} secondOpinion
 * @property {'system'|'light'|'dark'} theme
 */
/** @typedef {{ id: string, name: string, text: string, collects: boolean }} Prompt */
/** @typedef {{ id: string, name: string, description: string, enabled: boolean, builtIn: boolean }} Topic */
```

API keys stay in the top-level `secrets` key (`lib/settings/secrets.js`): never broadcast, exported or logged.

## 4. The computation: `lib/matching/` (pure, no chrome APIs, shared by worker, panel and evaluation)

```js
fingerprint(text) -> string                         // of a prompt's or topic's text
similarities(data, rows, weights) -> Float32Array    // one dot product per row, in lib/engine/dots
probabilityOf(similarity) -> number                  // calibration.json, fitted on eval/sets/dev
bandOf(probability, strictness) -> 'match'|'possible'|'none'
judge(post, similarityByPrompt, settings) -> { bands: Map<promptId, {band, probability, by}>, shown, reason }
topicOf(row, topicSimilarities, settings) -> topicId|null
```

- A second opinion (`post.answers[fingerprint(prompt.text)]`) replaces the model's probability for that prompt.
- `shown` = favourite, or kept, or no prompt collects, or a collecting prompt has band `match`.
  `possible` posts are offered under their prompt, collapsed, and never counted as matches.
- An ignored topic never hides a favourite or a post that matches a collecting prompt.

## 5. The model: `lib/engine/` (worker only)

- `encoder.ts` (AssemblyScript) builds to `encoder.wasm`, about 6 KB: a BERT encoder with 8-bit weights and
  WebAssembly relaxed SIMD (Chrome 114 and later; the manifest requires 120). Products are integers, so every
  CPU gives the same vector. One text per call, no threads.
- `tokenizer.js`: WordPiece, checked against the reference tokenizer.
- `engine.js`: `loadEngine() -> { model, embedPost(text): Int8Array, embedPrompt(text): Float32Array }`.
  It runs inside the service worker; the model file is streamed into its memory. Chrome frees all of it when
  the worker stops, and starting again takes a fraction of a second. There is no offscreen document.
- `model.json`: name, source repository and revision, licence, dimensions, prefix, sha256. The one place.

One model ships, chosen by the pre-registered comparison (docs/team/engineering-goals.md, ENG-4). There is no
model setting.

## 6. Collecting: `worker/collect.js`

1. A page sends `POSTS` (at most 8). The host comes from the sender, never from the payload.
2. Drop: removed, ignored author, site, word or link; ads unless `collectAds`. Update an already stored post
   only when the new text is longer.
3. Read each text with the model and compute its bands.
4. One transaction: posts and vectors. Posts that matched nothing are stored with `collected: false` when
   `rememberSkipped` is on, otherwise dropped.
5. Broadcast `CHANGED { rows }`. Answer the page: `collected`, `possible`, `skipped`, `ignored` or `retry`.

`collected: false` posts: newest 2,000, at most 14 days. Collected posts: at most 10,000; when full, posts that
nothing shows go first, then the oldest; never a favourite. The panel says so before it happens.

## 7. Second opinions: `lib/opinions/`

Only posts whose band is `possible` for a collecting prompt are asked about, after they are stored, one at a
time, newest first. The list of open questions is computed from the facts; there is no stored queue.

- `browser`: Chrome's built-in model, used automatically once Chrome has it. Free, on the device.
- `openai` or `jev`: only when the person switched that provider on; one provider, never a chain (DEC-5).

An answer of about one half means "not sure" and leaves the post `possible`.

## 8. Pages: `content/` (bundled into `content.js`)

One table of site adapters (`boundary`, `ignore`, `identity`, `text`, `author`, `ad`, `image`), one watcher, one
text reader. A post is read when at least half of it has been on screen for 300 ms in a visible tab. Text boxes
and anything typed are never read. Nothing is written into the page. The content script runs only on the default
sites and on sites the person added (`optional_host_permissions`).

## 9. The panel: `panel/`

`state.js` holds posts by row, vectors, prompt vectors, settings and the view (prompt, topic, site, author,
favourites, words, order). `feed.js` computes the list and all counts in one pass over typed arrays. `list.js`
keeps only the visible rows in the page. `CHANGED` updates only the named rows. The worker is asked for changes
(`COMMAND` messages) and answers with success or a reason; destructive commands can be undone for 10 seconds.

## 10. What 0.12.0 removes

Transformers.js, ONNX Runtime, both old models, the offscreen document, cross-origin isolation, the `offscreen`,
`alarms`, `idle` and `<all_urls>` permissions, model choice, thresholds and floors in Settings, idle refinement,
the re-check job, the minute retry, dynamic tags, the rule-based classifier, the Go installer and the companion app.
