# Chrome Web Store listing: ScrollCollector (draft)

**Kept by the 🧷 Browser-extension engineer; publishing is the owner's.** Everything the Chrome Web Store asks for: the
description, a reason for every permission, the single purpose, and the answers about data. It changes in the same commit
as `scripts/manifest.mjs`, `lib/sites.js` or anything that sends something. Nothing here is submitted by a seat (DEC-2).

**State (2026-12-25, version 0.12.0): for the owner's read before upload.** Description, single purpose, data answers and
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
| storage | Keeps the user's prompts and settings, and the key of a cloud service if they enter one, in the browser. Locked to the extension's own pages (`setAccessLevel`), so no script in a web page can read it. |
| unlimitedStorage | Without it Chrome may clear the collection when the disk is full, and `chrome.storage.local` ends at 10 MB; settings are kept there, and for 30 days after an update the list of 0.11.0. Everything stays on the device. |
| sidePanel | The collection is shown in Chrome's side panel, beside the page the user is scrolling. |
| scripting | Starts the page reader on a site the user has added and allowed (`chrome.scripting.registerContentScripts`), and in tabs that were already open when the extension was installed or updated. |
| Sites: LinkedIn, X, YouTube, Facebook, Instagram, Medium, GitHub, Hacker News | The posts are read on these pages. This is what the extension is for. Each site can be switched off in the panel. On LinkedIn a second small script runs in the page's own context, because LinkedIn keeps the address of a post only in the page's own data; it reads that address when asked, changes nothing and sends nothing. |
| Sites: the picture servers of those eight sites | Fetches the picture of a post from the site's own server when the post is collected, or kept as a possible match: once, without cookies or referrer. The list is `images` in `lib/sites.js`. |
| Optional: any site (`optional_host_permissions`) | Never granted at installation. When the user adds a site or chooses a cloud service, Chrome asks about exactly that address. When the user switches on "Every website", after a warning in the panel, Chrome asks about all websites. |

Not requested any more since 0.12.0: access to all websites, `tabs`, `favicon`, `alarms`, `offscreen`, `idle`.

**People who come from 0.11.0** have allowed every website, and Chrome keeps that after the update until they press "Give it
back" in the settings. So Chrome does not ask them again when they switch on "Every website"; about a single address it
still does. Until they switch it on, only the sites on their list are read.

## Data use (Privacy practices tab)
The store asks for this also when data is handled only on the user's device ([User Data FAQ][faq], question 3). Google names
the boxes on [this page][boxes] and gives examples in question 4 of the FAQ (read 2026-12-25). What stands beside the boxes in
the dashboard is not public, so compare it when you fill in the form. "Added sites" are those the user adds, and every
website while the user has switched that on.

| Data type | Tick? | What and why |
|---|---|---|
| Personally identifiable information | **Yes** (to be safe) | Names and profile addresses of the people who wrote the stored posts. The user is asked for nothing about themselves. |
| Health information | **Yes** | A post or the user's own prompt can speak of somebody's health, and on an added site the page can be a letter from a clinic. |
| Financial and payment information | **Yes** | A post or the user's own prompt can speak of somebody's money, and on an added site the page can be that of a bank. |
| Authentication information | **Yes** (to be safe) | Only if the user enters the key of a cloud service. Kept in the browser, sent only to that service, never shown again in full. |
| Personal communications | **Yes** | On an added site, what looks like a post can be a message or a mail; private messages on the eight sites are not read. |
| Location | No | Not asked for and not worked out. |
| Web history | **Yes** (to be safe) | Each stored post keeps its address and when it was first seen. On an added site that can be the address of the page, with the words of a search in it. No other browsing is recorded. |
| User activity | No | No click, scrolling or typing is recorded. The page reader notices which posts are on the screen, to take only those. |
| Website content | **Yes** | Text, address, author and picture of posts that were on the user's screen on sites they switched on. Kept in the browser to build the collection; a cloud service the user switches on gets the text of posts that may match. |
| Other user data | **Yes**, once the form has it | The user's prompts: no other box is for what somebody writes into the extension. |

"Other user data" comes in January 2027 ([announcement][news]). It is for what is sent from the device and fits no other box,
and it asks what that is and why:
> The user's prompts: what they are looking for, in their own words. The extension compares posts with them on the device. Only
> if the user switches on a cloud service for a second opinion, that service gets the prompt with the text of each post it is
> asked about.

"I do not collect any user data", which comes at the same time, stays empty.

[faq]: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq
[boxes]: https://developer.chrome.com/docs/webstore/troubleshooting
[news]: https://developer.chrome.com/blog/cws-updates-dec-2026

The three certifications are true: no data is sold or transferred outside the approved use cases, none is used for
anything but the single purpose, none is used for creditworthiness or lending.

**Before anything is read,** the panel says what is read, what is kept and what may leave the device, and the user presses
Start ([Disclosure Requirements](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements); FAQ
question 10: it must be said in the product, not only in the privacy policy). After an update that changes this, the panel
says what has changed.

**What leaves the device:** pictures are fetched from the site's own servers, as above. Beyond that nothing, unless the user
switches on one cloud service and enters its key. Then the user's prompt and the text of posts that may match go to that one
service (`api.openai.com`, `api.typesafe.ai`, or the address the user sets): only posts the user scrolls past from then on, and
at most a number per day the user sets. E-mail addresses and phone numbers are taken out of the text where they are
recognised; the prompt goes as the user wrote it. The author's name goes along only if the user says so; names in the words
of a post stay there. Services are never chained, posts that were stored before are never sent, and there are no reports to
anyone (DEC-5).

**Privacy policy address:** needed, because the extension handles user data (FAQ, question 6). The owner hosts
`docs/PRIVACY.md` publicly and pastes the address.

**Contact (developer and support):** hi@fauzul.com.
