<!--
DRAFT for the owner's read. Written from the code of version 0.12.0. The owner approves the words, fills in the date and
hosts this page at a public address; the Chrome Web Store asks for that address. Every sentence here is also in
docs/STORE-LISTING.md with the code behind it. A change to what is read, kept or sent changes this page in the same
commit.
-->

# ScrollCollector privacy policy

_Last updated: [date of publishing]_

ScrollCollector is a Chrome extension that keeps the posts you scroll past when they match your own words. This page
says what it reads, what it keeps, and when anything leaves your computer.

**In short:** nothing is read before you press Start. What it keeps stays in your browser, on your computer. What you
type is never read. Nothing is sent to an AI service unless you switch one on yourself. We run no server and receive
nothing.

## What it reads
On the sites that are switched on (at first LinkedIn, X, YouTube, Facebook, Instagram, Medium, GitHub and Hacker News) it
reads the posts that have been on your screen: the text, the author's name and profile address, the address of the
post, whether the site marks it as promoted, and which picture belongs to it. Posts you never scrolled to are not read
into your collection.

Chrome lets it read only those sites. When you add a site, Chrome asks you about exactly that site. Reading every website
is a separate switch; it is off unless you turn it on. On a site you add it takes what looks like a post or an article,
so do not add sites that show private things. (Version 0.11.0 and earlier had permission for every website, and Chrome
keeps it after an update. All the same, only the sites that are switched on are read, and a button in the settings gives
that permission back.)

It never reads what you type: no comment, message, draft, search, form or password. It writes nothing into the pages.

## What it keeps
- Posts that match your prompts. While none of your prompts collects, every post you scroll past on those sites.
- Posts that may match, apart from the others, for 14 days.
- Posts that match nothing are not kept, unless you switch on "Remember posts that match nothing"; then for 14 days.
- A small picture of a post, your prompts and settings, the addresses of posts you removed (so that they do not come
  back), and the key of a cloud service if you enter one.

All of this is in your browser's own storage on your computer, at most 10,000 collected posts. The comparing is done on
your computer, by a small model that is part of the extension and, where your Chrome has it, by Chrome's built-in model.

## When something leaves your computer
- **Pictures.** When a post is collected, the extension fetches the post's preview image from the site's own image server,
  once, without cookies and without saying which page you are on. That server sees a request for a picture from your
  computer, as it does when the page itself shows it.
- **A cloud service, only if you switch one on.** For a second opinion on posts that may match you can choose OpenAI or
  Jev (by TypeSafe). Then your prompt and the text of such a post are sent to the one service you chose, under your own
  key. Only posts collected after you switched it on are sent, at most as many a day as you allow. E-mail addresses and
  phone numbers are taken out of the text first, where they are recognised. The author's name is sent only if you say so. What the service does with
  it is in that service's own privacy policy. Your key is kept in your browser and sent only to that service.
- **Chrome's built-in model, only if you press Download.** Chrome then downloads the model from Google. Your posts are not
  part of that.

There are no analytics, no tracking and no advertising. The extension downloads no program code.

## Sharing
We receive none of your data, so we cannot sell or share it. The use of information by ScrollCollector adheres to the
Chrome Web Store User Data Policy, including the Limited Use requirements.

## Your control
- Pause collecting, switch a site off, or take Chrome's permission for a site back at any time.
- Remove posts, or everything ("Erase everything" in the settings).
- Save your collection as a file (JSON, CSV or HTML) and bring it back from the JSON file.
- Removing the extension deletes everything it stored. Files you saved stay yours.

## Changes and contact
If this policy changes, the new version is posted at this address with a new date, and the extension says so when what it
reads, keeps or sends changes. Questions: hi@fauzul.com.
