# ScrollCollector

Good posts scroll away. ScrollCollector is a Chrome extension that keeps the ones you were looking for.

You write what you are looking for, in your own words. While you scroll LinkedIn, X, YouTube, Facebook, Instagram,
Medium, GitHub, Hacker News or a site you add, the posts that match are collected in Chrome's side panel. A small language
model inside the extension compares each post with your words, on your computer. There is no account and no server.

<img src="docs/images/panel.png" width="800" alt="The side panel twice. On the left, in light colours, all collected posts, each with the prompt it matches and how strongly. On the right, in dark colours, only the posts that match the prompt Bread, the strongest first. People and posts are invented.">

## What it does

- **Several prompts, each with its own list.** Every post shows which prompts it matches. Under a prompt the strongest
  match comes first; under "All" the newest.
- **Matches and possible matches.** What clearly fits is collected. What only may fit waits in a group of its own for 14
  days, so you see it without having to trust it. Changing a prompt changes the lists at once, also for posts collected
  earlier.
- **Collect or only sort.** A prompt can collect posts, or only sort what is there. While no prompt collects, every post
  you scroll past is kept, except promoted and ignored ones.
- **Second opinions.** Where Chrome has its own built-in model, it is asked about possible matches by itself. A cloud
  service (OpenAI or Jev, with your own key) can do that instead; it is off until you switch it on.
- **Finding things again.** Search in any word order, filter by site, author and topic, mark favourites, ignore authors,
  sites, words, links or topics. Everything works with the keyboard.
- **Your own files.** Save the list you see or the whole collection as HTML (opens anywhere, offline), CSV or JSON, and
  bring a collection back from its JSON file.

## Install

1. Download `scrollcollector-<version>.zip` from the [releases](https://github.com/fauzulkc/ScrollCollector/releases) and
   unzip it into a folder that will stay where it is.
2. Open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose that folder.
3. Press the ScrollCollector button in the toolbar. The panel says what is read and what is kept. Nothing is read before
   you start it there.

It needs Chrome 120 or newer, or another browser built on it that has a side panel.

**Updating.** Chrome ties a collection to the folder the extension was loaded from. So replace the contents of that same
folder with the new version and press the reload button on `chrome://extensions`: everything stays. In another folder the
new version starts empty. Then bring your posts and prompts back from a JSON file you saved before (**Export**), with
**Restore posts from a file**.

**Coming from 0.11.0.** In the same folder your posts, prompts, sites and ignore lists all come over, and the panel says
what has changed. The JSON file that 0.11.0 saves is no full copy: it holds your first prompt, but no other prompts, no
sites, no ignore lists, and no posts that the prompt or an ignore list hides. Before you save one there, press **Hidden by
prompt**, and take out of the ignore lists whatever hides posts you want to keep. That version had access to every website,
and Chrome keeps this permission. The new version reads only the sites that are switched on in its settings, and there you
can give the rest back.

## What to expect

- The model reads English best. In other languages it suggests possible matches instead of deciding.
- Short prompts are fine. Reword a prompt and watch its number; longer is not always better.
- Only posts you scroll past are compared and kept. What you type is never read.
- Sites change their pages. When the posts of one of the eight sites above cannot be read any more, the panel says so.
- Each browser profile has its own collection of up to 10,000 posts; nothing is synchronised.

## Privacy

Your collection stays in your browser. When a post is collected or may match, its picture is fetched from the site's own
servers. Nothing goes to an AI service unless you switch one on. The whole policy: [docs/PRIVACY.md](docs/PRIVACY.md).

## How it works

One idea: store facts, compute everything else. A post is stored once, with a small vector of what the model understood;
matches, topics and counts are computed whenever you look. That is why a changed prompt needs no re-check and why saving a
post takes the same time however large the collection is. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains it, and
[BUILD.md](BUILD.md) how to build, test and measure it.

## Licence

ScrollCollector is **source-available**. It is free for personal and other non-commercial use: you may use, change and share
it under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use needs a licence from the owner:
hi@fauzul.com.

Copies obtained under the earlier MIT declaration (up to and including version 0.11.0) keep that licence. The parts bundled
with the extension keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contributing

Issues and suggestions are welcome. Outside code contributions are not accepted for now (see
[CONTRIBUTING.md](CONTRIBUTING.md)). Please report security problems privately (see [SECURITY.md](SECURITY.md)).
