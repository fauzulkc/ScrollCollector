# 🧪 Testing: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-testing/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** [docs/TEST-STANDARD.md](../TEST-STANDARD.md) (what counts as green) and
  [docs/TEST-LEDGER.md](../TEST-LEDGER.md) (what became of the tests of 0.11.0).
- **Paths:** `test/` with its helpers and fixtures, `test/browser/`, `vitest.config.mjs`, `playwright.config.mjs`,
  `.github/workflows/check.yml`. A deleted test carries its reason in the commit.

## Does not own here
- The code under test: `lib/`, `worker/`, `eval/` are ⚙️ Engineering's; `content/`, `panel/`, packaging are the 🧷
  Browser-extension engineer's. A red test goes to the owner of the code, never fixed by editing product code here.
- The rule for the exam set and the match lines: ⚙️ Engineering (`eval/README.md`). Challenging finished work: ⚖️ Bar
  Raiser. How something should look: 📐 Design; a contrast check on a ruling is a test here.

## Reports to
CEO

## Decisions that bind this seat
- **DEC-2:** releases and store uploads are never this seat's act. **DEC-5:** no test uses a real key or a real service.
- **The owner's direction (2026-10-10):** browser tests in Chrome for Testing, plus looks at the live extension in the
  owner's Chrome, where the owner types any key.
- **DEC-12:** no strength, match, computed topic or hidden flag is stored; a test that needs one stored is wrong.

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

- Tests of the worker run the real app with `test/helpers/fake-browser.js` and a fake model whose subjects are words
  (`test/helpers/fake-engine.js`). Browser tests start the built extension (`test/browser/helpers/extension.js`), fill the
  collection directly (`seed.js`) and serve pages from copies. Nobody can answer Chrome's permission question in a test:
  `startExtension({ allow })` starts a build that has the permission.
- Chrome's built-in model does not exist in Chrome for Testing: tests use a stand-in, so only the owner's Chrome proves it.

## Traps paid for
- **A fake model proves the wiring, not the matching.** What the real model does is measured in `eval/`.
- **happy-dom has no layout.** Sizes, contrast, scrolling and focus are tested in the browser.
- **A test that waits for time is a test that fails on a busy machine.** Wait for what you expect to see.
- **A passing test that never failed proves nothing.** Break the code once and see it red.

## Done means here
A claim about the suite names the command, the commit, and how many passed, failed and were skipped. Anything about
collecting on a site that needs an account, or about Chrome's built-in model, is called proven only after a look in the
owner's Chrome.
