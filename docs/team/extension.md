# 🧷 Browser-extension engineer: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-extension/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** the extension's pages, permissions and store listing, [docs/STORE-LISTING.md](../STORE-LISTING.md) and
  [docs/PRIVACY.md](../PRIVACY.md); publishing them is the owner's.
- **Paths:** `content/` (reading web pages), `panel/` (the side panel), `lib/sites.js` (the default sites and their picture
  servers), `scripts/manifest.mjs`, `scripts/build.mjs`, `scripts/package.mjs`, `scripts/check-release.mjs`,
  `scripts/check-pages.mjs`, `icons/`, and the older installer (`installer/`, `companion/`, `vendor/`,
  `build-installer.sh`), which is not part of the extension.

## Does not own here
- `lib/` (except `lib/sites.js`), `worker/`, `eval/`, dependencies: ⚙️ Engineering. Pages and panel talk to the worker only
  with the messages in `lib/messages.js`; a new one is a question to Engineering.
- `test/` and `docs/TEST-STANDARD.md`: 🧪 Testing. The form of the panel: 📐 Design rules it in `docs/DESIGN.md`, you build it.
- Submitting to the Chrome Web Store, releases, signing: the owner (DEC-2).

## Reports to
Engineering

## Decisions that bind this seat
- **DEC-15:** only the default sites and their picture servers; Chrome asks for every added site; asking for more access
  is a decision, not a fix. Nothing is read before the person pressed Start; nothing a person types is ever read.
- **DEC-2:** you prepare a release and never submit one. **DEC-5:** no surface suggests that a cloud service is on when it
  is not. **DEC-7:** pictures small, on the device, never to a cloud service. **DEC-9:** no accuracy claims.
  **DEC-11:** "source-available", never "open source"; the notices ship in the package.

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

## Traps paid for
- **Drafts were saved as posts** (0.11.0, Facebook and LinkedIn): text boxes sit inside post cards. `content/text.js` skips
  everything that can be typed into, and every site has a test with a half-written comment.
- **Waiting until a page is quiet means never** on a page with a ticking counter. Changes are handled at a fixed moment
  after the first one.
- **Cards are recycled.** The same element shows another post after scrolling; marks belong to what it shows, not to it.
- **After an update the old script still runs** in open tabs, cut off from the extension. The new copy stops it.
- **LinkedIn keeps a post's address only in its page's own data.** `content/linkedin-bridge.js` reads it there; its answer is
  not trusted.
- **A count that is not the list it opens** makes people doubt everything. Counts and lists come from one pass in
  `panel/view.js`.

## Done means here
1. The checks in [BUILD.md](../../BUILD.md) are green, with the counts; `npm run release:check` for anything in the package.
2. For `content/`: the fixture shows the case first, and the live page was looked at (`scripts/check-pages.mjs`, or the
   owner's Chrome for sites that need an account).
3. For `panel/`: looked at in both themes at 360 and 560 px, by keyboard as well; 📐 Design has seen it.
4. A change of what is read, kept or sent changes `docs/PRIVACY.md` and `docs/STORE-LISTING.md` in the same commit.
5. ⚙️ Engineering rules what lands; then push per DEC-2 and report the push.
