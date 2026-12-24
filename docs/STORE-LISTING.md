# Chrome Web Store listing: ScrollCollector (draft)

**Kept by the 🧷 Browser-extension engineer; publishing is the owner's.** Everything the Chrome Web Store asks for: the
description, a reason for every permission, the single purpose, and the answers about data. It changes in the same commit
as `scripts/manifest.mjs`, `lib/sites.js` or anything that sends something. Nothing here is submitted by a seat (DEC-2).

**State (2026-12-24, version 0.12.0): for the owner's read before upload.** Description, single purpose, data answers and
`docs/PRIVACY.md` are drafts in plain words. No sentence here may say how accurate matching or topics are (DEC-9).

## Package
- Upload: `releases/scrollcollector-<version>.zip`, made and checked by `npm run package`.
- The store refuses a version that is equal to or lower than the one it has.
- Pictures of 1280 by 800: `docs/images/store-1.png` to `store-3.png`, made by `npm run pictures` from invented posts.

## Description
In the manifest, at most 132 characters:
> Collects the posts you scroll past that match your own words. A small model inside the extension decides, on your device.

In the store:
> Good posts scroll away. ScrollCollector keeps the ones you were looking for.
>
> Write what you are looking for in your own words, as many prompts as you like. While you scroll LinkedIn, X, YouTube,
> Facebook, Instagram, Medium, GitHub, Hacker News or a site you add, the posts that match are collected in Chrome's
> side panel. Each prompt has its own list, the best match first. Posts that only may match wait in a group of their own.
>
> Search, filter by site, author or topic, mark favourites, and save everything as a file you can open anywhere.
>
> It works on your computer. A small language model is part of the extension and compares each post with your words.
> Where Chrome has its own built-in model, that one is asked about the unclear posts. Your collection stays in your
> browser. There is no account and no server.
>
> Only if you want: switch on a cloud service (OpenAI or Jev) with your own key for a second opinion on unclear posts. It
> is off until you turn it on.
>
> Good to know: the model reads English best. In other languages it suggests possible matches instead of deciding.
>
> Free for personal and other non-commercial use.

## Single purpose
> ScrollCollector collects posts the user scrolls past on social feeds and sites they choose, when those posts match what
> the user says they are looking for, and shows them in Chrome's side panel.

## Remote code
**No, I am not using remote code.** All JavaScript and WebAssembly and the model are in the package. `'wasm-unsafe-eval'` in
the content security policy runs the packaged WebAssembly only. The optional cloud services answer with data, never code.

## Permissions
| Permission | Reason |
|---|---|
| storage | Keeps the user's prompts, settings and collection in the browser. Locked to the extension's own pages (`setAccessLevel`), so no script in a web page can read it. |
| unlimitedStorage | A collection of up to 10,000 posts with small pictures can outgrow Chrome's default limit; Chrome could then delete it. Everything stays on the device. |
| sidePanel | The collection is shown in Chrome's side panel, beside the page the user is scrolling. |
| scripting | Starts the page reader on a site the user has added and allowed (`chrome.scripting.registerContentScripts`), and in tabs that were already open when the extension was installed or updated. |
| Sites: LinkedIn, X, YouTube, Facebook, Instagram, Medium, GitHub, Hacker News | The posts are read on these pages. This is what the extension is for. Each site can be switched off in the panel. On LinkedIn a second small script runs in the page's own context, because LinkedIn keeps the address of a post only in the page's own data; it reads that address when asked, changes nothing and sends nothing. |
| Sites: the picture servers of those eight sites | Fetches the post's preview image from the site's own image server when the post is collected, once, without cookies or referrer. The list is `images` in `lib/sites.js`. |
| Optional: any site (`optional_host_permissions`) | Never granted at installation. Used only when the user adds a site, switches on "every website", or switches on a cloud service: Chrome then asks the user about exactly that address. |

Not requested any more since 0.12.0: access to all websites, `tabs`, `favicon`, `alarms`, `offscreen`, `idle`.

## Data use (Privacy practices tab)
The store asks for this also when data is handled only on the user's device (User Data FAQ, question 3; read 2026-12-24).

| Data type | Tick? | What and why |
|---|---|---|
| Website content | **Yes** | Text, address, author and picture of posts that were on the user's screen on sites they switched on. Kept in the browser to build the collection. |
| Web history | **Yes** (to be safe) | Each collected post keeps its own address. No other browsing is recorded. |
| Authentication information | **Yes** (to be safe) | Only if the user enters the key of a cloud service. Kept in the browser, sent only to that service, never shown again in full. |
| Personally identifiable information | **Yes** (to be safe) | Names of the authors of collected posts. Nothing about the user. |
| Personal communications | No | Feeds and articles only. Nothing the user types is read. |
| Health, Financial and payment, Location, User activity | No | None of these is read. |

The three certifications are true: no data is sold or transferred outside the approved use cases, none is used for
anything but the single purpose, none is used for creditworthiness or lending.

**Before anything is read,** the panel says what is read, what is kept and what may leave the device, and the user presses
Start (program policy "Disclosure Requirements"; FAQ question 10: the disclosure must be in the product, not only in the
privacy policy). After an update that changes this, the panel says what has changed.

**What leaves the device:** pictures are fetched from the site's own servers, as above. Beyond that nothing, unless the user
switches on one cloud service and enters its key. Then the user's prompt and the text of posts that may match and were
collected from then on go to that one service (`api.openai.com`, `api.typesafe.ai`, or the address the user sets); e-mail
addresses and phone numbers are blanked where they are recognised; the author's name only if the user says so; at most a number per day the user
sets. Services are never chained, stored posts are never sent, and there are no reports to anyone (DEC-5).

**Privacy policy address:** the owner hosts `docs/PRIVACY.md` publicly and pastes the address.

**Contact (developer and support):** hi@fauzul.com.
