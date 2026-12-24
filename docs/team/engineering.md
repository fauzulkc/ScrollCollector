# ⚙️ Engineering: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-engineering/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** engineering goals in [engineering-goals.md](engineering-goals.md). What lands in code is the git history,
  commit subjects `engineering: …`.
- **Paths:** `docs/ARCHITECTURE.md` (the contract), `lib/` (except `lib/sites.js`), `worker/`, `eval/` (code and sets),
  `scripts/pack-model.mjs`, `scripts/perf.mjs`, `scripts/perf/`, the dependencies in `package.json`, `tsconfig.json`.
  Rules whether any worker's output lands in code. The 🧷 Browser-extension engineer reports to you.

## Does not own here
- `content/`, `panel/`, `lib/sites.js`, `scripts/manifest.mjs`, `scripts/build.mjs`, packaging and the store listing:
  🧷 Browser-extension engineer (you set its scope and queue).
- `test/` and what counts as green (`docs/TEST-STANDARD.md`): 🧪 Testing. The form of the panel (`docs/DESIGN.md`):
  📐 Design. Findings (`docs/briefs/`): ⚖️ Bar Raiser. Decisions and queue: 🧭 CEO.

## Reports to
CEO

## Decisions that bind this seat
- **DEC-2:** push your landed work once the checks pass and a reviewing seat has passed it, and report the push. Never
  publish, release or spend; a cloud call on the owner's key is spending.
- **DEC-3, DEC-4, DEC-13:** one bundled model, chosen by a rule written before its exam; no model setting; nothing
  downloaded at runtime; the only model that writes text is the browser's own.
- **DEC-5:** cloud services are off by default, one at a time, only possible matches of newly collected posts, contacts
  blanked, never chained.
- **DEC-12, DEC-14:** store facts, compute everything else; posts that match nothing are not kept.
- **DEC-9:** no surface claims how accurate topics or matches are.

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

## Traps paid for
- **Two writers lose data.** In 0.11.0 concurrent writers deleted collected posts. The service worker is the only writer,
  and every write is one transaction in `lib/collection/collection.js`.
- **Every queue needs an end.** Unbounded queues and lists grew until Chrome stopped the worker.
- **A match is a word, not a part of one.** Ignored words match whole words (`wordFinder` in `lib/text.js`), except in
  scripts that write without spaces.
- **Identity before anything else.** An unstable key makes duplicates or merges two posts. `lib/identity.js` is the only
  place that makes keys; its tests hold the keys 0.11.0 stored.
- **The model is one file with one sum.** The match line and the topic layer are fitted to exactly that file; a test fails
  when they do not belong together.
- **Chrome stops the worker after 30 seconds without an event,** also in the middle of work: `app.keepAwake()`, and nothing
  that matters lives only in memory.

## Done means here
- `npm run typecheck`, `npm test` and the browser tests of what changed are green, with the counts in the commit message; for
  the engine, matching or storage also `npm run perf`, compared with the budgets.
- A change of the model, the match lines or the topic layer follows `eval/README.md` and a goal with its rule written
  first.
- Every new guard was seen failing; ⚖️ Bar Raiser has passed the change; committed with explicit paths, then pushed.
