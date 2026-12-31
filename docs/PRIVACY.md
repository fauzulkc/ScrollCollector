<!--
Written from the code of version 0.12.0. Before a release the owner approves the words, writes the day into the line "Last
updated" (`npm run release:check` refuses the page without one) and hosts the page at a public address, which the Chrome
Web Store asks for. The answers for the store's form are in docs/STORE-LISTING.md. A change to what is read, kept or sent
changes both pages in the same commit.
-->

# ScrollCollector privacy policy

_Last updated: [date of publishing]_

ScrollCollector is a Chrome extension that keeps the posts you scroll past when they match your own words. This page
says what it reads, what it keeps, and when anything leaves your computer.

**In short:** after you install it, nothing is read before you press Start. What it keeps stays in your browser, on your
computer. What you type is never read. Nothing is sent to an AI service unless you switch one on yourself. We run no
server and receive nothing.

## What it reads
On the sites that are switched on (at first LinkedIn, X, YouTube, Facebook, Instagram, Medium, GitHub and Hacker News) it
takes the posts that have been on your screen: the text, the author's name and profile address, the address of the
post, whether the site marks it as promoted, and which picture belongs to it. Nothing of a post you never scrolled to
leaves the page.

It never reads what you type: no comment, message, draft, search, form or password, and no preview of it. On those sites
it does not read private messages or private repositories either. Sites you ignore are not read, and it does not run in
incognito windows. It writes nothing into the pages and gives them no sign that it is there.

Chrome lets it read only those sites. When you add a site, Chrome asks you about exactly that site. There it takes what
looks like a post, an article or a discussion, and that can be private: a message, your health, your money. So do not add
sites that show such things. A post without an address of its own gets that of the page, and on a search page this can
contain the words you searched for. Reading every website is a separate switch with a warning of its own; it is off unless
you turn it on.

Version 0.11.0 and earlier had permission for every website, and Chrome keeps it after an update. All the same, only the
sites that are switched on are read, and a button in the settings gives that permission back.

## What it keeps
- Posts that match your prompts. While none of your prompts collects, every post you scroll past on those sites, except
  promoted and ignored ones.
- Posts that may match, apart from the others, for 14 days. One that no longer may match, because you changed a prompt,
  goes within a day, unless a second opinion was asked about it.
- Posts that match nothing are not kept, unless you switch on "Remember posts that match nothing"; then for 14 days.
- With each post the time you saw it, a small picture if it has one, your marks and the second opinions about it.
- Your prompts and settings, and the key of a cloud service if you enter one.
- The addresses of posts you removed and a number worked out from their words, so that they do not come back.
- After an update from 0.11.0, the list of that version for 30 days, in case you want to go back to it. A post you remove
  goes from that list, too.

All of this is in your browser's own storage on your computer. The collection holds at most 10,000 posts. When it is full,
posts that no prompt matches any more go first, then the oldest; favourites and posts you kept always stay. The comparing
is done on your computer, by a small model that is part of the extension and, where your Chrome has it, by Chrome's
built-in model.

## When something leaves your computer
- **Pictures.** When a post is collected, or kept because it may match, the extension fetches its picture from the site's
  own picture server, once, without cookies and without saying which page you are on. That server sees a request for a
  picture from your computer, as it does when the page itself shows it. Nothing is fetched from a server whose permission
  you took back in Chrome, and nothing for sites you added.
- **A cloud service, only if you switch one on.** For a second opinion on posts that may match you can choose OpenAI or
  Jev (by TypeSafe). Then your prompt, as you wrote it, and the text of such a post are sent to the one service you chose,
  under your own key. Only posts you scroll past after switching it on are sent, never those that were stored before, and at
  most as many a day as you allow. E-mail addresses and phone numbers are taken out of the post first, where they are
  recognised. The author's name is sent only if you say so; names in the words of a post stay there. What the service does
  with it is in that service's own privacy policy. Your key is kept in your browser and sent only to that service, at the
  address in the settings.
- **Chrome's built-in model, only if you press Download.** Chrome then downloads the model from Google. Your posts are not
  part of that.

There are no analytics, no tracking and no advertising. The extension downloads no program code.

## Sharing
We receive none of your data, so we cannot sell or share it. The use of information by ScrollCollector adheres to the
Chrome Web Store User Data Policy, including the Limited Use requirements.

## Your control
- Pause collecting, switch a site off, ignore it, or take Chrome's permission for it back at any time.
- Remove posts, or all of them with "Erase everything" in the settings, which also deletes the list of 0.11.0. Your prompts,
  settings and keys stay until you delete them too.
- Save your collection as a file (JSON, CSV or HTML) and bring it back from the JSON file.
- Removing the extension deletes everything it stored. Files you saved stay yours.

## Changes and contact
If this policy changes, the new version is posted at this address with a new date, and the extension says so when what it
reads, keeps or sends changes. Questions: hi@fauzul.com.
