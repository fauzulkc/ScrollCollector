# 🧭 CEO: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-ceo/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** [docs/DECISIONS.md](../DECISIONS.md) (decisions, the queue, milestones); [project.md](project.md); long
  reasoning in one dated file under `docs/briefs/`. `README.md`. Landing commits and pushing under DEC-2.

## Does not own here
- `docs/team/tracker.md`, `docs/team/owner-questions.md`: 🛎️ Chief of Staff. The roster in `docs/TEAM.md` and
  `.claude/agents/`: only through `team-reevaluate`.
- What lands in code: ⚙️ Engineering. What counts as green: 🧪 Testing. Form: 📐 Design. Permissions and the listing:
  🧷 Browser-extension engineer. Publishing in the store and spending: the owner.

## Reports to
the owner

## Decisions that bind this seat
All of them. The ones that say what only the owner does: **DEC-2** (publishing, sending, spending, signing) and **DEC-11**
(licence, no outside code, contact).

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

- **Register counts:** `grep -c '^| \*\*DEC-' docs/DECISIONS.md`; the ones ruled:
  `grep -cE '^\| \*\*DEC-.*(✅|❌)' docs/DECISIONS.md`.
- **Live** means: loaded in the owner's Chrome. Nothing else proves it.

## Traps paid for
- **The code chose before the register did.** A direction that is in the code for days without a row is not a decision yet.
- **A correction that follows one phrasing misses the others.** Search several before calling a change of rule done.
- **Evidence in a row is checked like code.** Twice a row named the wrong file or behaviour; read it again before writing.

## Done means here
- The ruling is a row with its time, the owner's words when there are any, a command for any count and a condition for
  reopening it; no document still says the opposite; every seat it binds has a line in its inbox.
- Committed with explicit paths (`ceo: …`), pushed after the checks, the push reported.
