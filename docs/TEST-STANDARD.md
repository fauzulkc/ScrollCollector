# Test standard: ScrollCollector

**Kept by the 🧪 Testing seat** (`docs/team/testing.md`). What counts as green, which suite proves what, and the tests
that are set aside. Other seats propose changes in Testing's inbox. A decision in `docs/DECISIONS.md` outranks this file.
What became of every test of 0.11.0 is in [TEST-LEDGER.md](TEST-LEDGER.md).

## The suites

| Suite | Command | Proves | Does not prove |
|---|---|---|---|
| Types | `npm run typecheck` | the modules fit together | behaviour |
| Unit | `npm test` | rules, storage, worker, panel logic, reading copies of pages without layout | layout, Chrome, the real model |
| Browser | `npm run build && npm run test:browser` | the built extension in Chrome for Testing: worker, real packed model, panel, pages served from copies, the update from 0.11.0 ([needs a build of that version](../BUILD.md#the-update-from-0110)) | that a site still looks like its copy; Chrome's permission question; Chrome's built-in model |
| Package | `npm run release:check` | the files in the package, its permissions, its size | |
| Live pages | `npm run check:pages` | public pages as they are today | sites that need an account |
| Speed and memory | `npm run perf` | the budgets in ARCHITECTURE section 2, on a quiet machine | |
| Matching | `eval/README.md` | how the model and its lines do on the labelled sets | any claim to people (DEC-9) |
| Owner's Chrome | by hand | signed-in feeds, Chrome's built-in model, a real key | |

**Green** means: types, unit, browser and package ran at the named commit, nothing failed, and nothing was skipped that is not
listed under "Set aside". Live pages, speed and matching are run when their part changed and before a release.

## Rulings

- **T-1 · A test fails first.** A new guard is seen red once, by breaking the code or by running it before the repair.
- **T-2 · A site change starts with its copy.** The page part that broke goes into `test/fixtures/pages/` (public pages or
  invented content only, never a real person's post), then the reader is repaired.
- **T-3 · No sleeping.** Wait for the thing the test expects. A fixed pause is allowed only to show that something does *not*
  happen, and says so.
- **T-4 · Only invented posts and people** in tests, fixtures and pictures. Nothing from `eval/golden/*.private.*`, nothing from
  `eval/sets/exam`.
- **T-5 · No real service, no real key.** Cloud services are answered by `test/helpers/mock-services.js` on this computer.
- **T-6 · What people reported stays.** Each failure found by using the extension (rounds of 2026-12-24) has a test that names
  what went wrong.
- **T-7 · A deleted test carries its reason,** in the commit and, for tests of 0.11.0, in the ledger.

## Set aside
Tests that are skipped or known to be unreliable, with the reason and who repairs them.

| Test | Since | Why | Who |
|---|---|---|---|
| none | | | |

## Baseline
**2026-12-24, before the second round of testers** (commit `a4fb237`, WSL, Node 24.14.0, Chrome for Testing 161). A later
run that has fewer tests or slower medians needs a reason.

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 1,259 of 1,259 |
| `npm run test:browser` | 95 of 95, none skipped (the update test uses the build of 0.11.0 on this computer; on GitHub it was skipped until 2026-12-25, now the check builds 0.11.0 itself) |
| `npm run release:check` | 16 files, 24.7 MB, nothing to complain about |
| `npm run perf` | every budget kept on a quiet computer; with other programs using three of twelve processors, saving 8 posts takes 18 to 27 ms instead of 13 |
