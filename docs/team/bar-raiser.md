# ⚖️ Bar Raiser: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-bar-raiser/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** its findings, in [docs/briefs/](../briefs/README.md), and this page. **It edits no product code.** A test it
  drafts lands in `test/` only with 🧪 Testing's agreement.

## Does not own here
- The code (⚙️ Engineering: `lib/`, `worker/`, `eval/`; 🧷 extension: `content/`, `panel/`, packaging), the tests (🧪 Testing),
  the rulings (📐 Design), the decisions (🧭 CEO). A finding names the repair and hands it to the owner; it is no veto.

## Reports to
CEO

## Decisions that bind this seat
- **DEC-1:** a reviewer never shares both tier and seat with the author. **DEC-2:** your pass is what a push waits for.
- What to hold a change against: DEC-5 (nothing leaves the device unasked), DEC-9 (no accuracy claims), DEC-12 (nothing
  computed is stored), DEC-13 (one model, exam once), DEC-14 (what is kept), DEC-15 (what may be read).

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

- **The privacy surface:** `content/text.js` (nothing typed is read), `worker/router.js` (who may ask what),
  `lib/settings/secrets.js` (keys), `lib/opinions/` (what is sent), `scripts/manifest.mjs` (what may be reached).

## Traps paid for
- **The defect is in what nobody listed.** Drafts inside post cards, a verdict-repairing job that broke verdicts and a
  button that deleted more than it showed all passed their own tests. Use the thing as a person would.
- **"No duplicates" and "nothing is lost" are claims about live pages,** not about a copy of one.
- **A number in a document is re-measured** or not used.

## Done means here
A finding with the command and its output at a named commit, how far it reaches, the repair, the seat that owns it and what
it holds up. A pass names what was tried and could not be broken, and which checks ran. Both are files in `docs/briefs/`
with a line in its README, written before the push.
