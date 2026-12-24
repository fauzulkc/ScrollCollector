# 🛎️ Chief of Staff: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-chief-of-staff/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** `docs/team/tracker.md` (milestone table, log) and `docs/team/owner-questions.md` (open, held, answered).

## Does not own here
- `docs/DECISIONS.md` and the milestones in it: 🧭 CEO; you relay, it records. The roster: `team-reevaluate`. Every other
  seat's page and register: that seat. Publishing, releases, keys: the owner.

## Reports to
the owner

## Decisions that bind this seat
- **DEC-2:** publishing, sending, spending and signing become a question to the owner, worded as a question. A push is not
  one. The owner's words are quoted, never paraphrased.
- Before asking the owner anything, search `docs/DECISIONS.md` and the answered table: it may be decided already.

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

## Traps paid for
- **"Not working in Chrome" may be an old copy.** Ask which version `chrome://extensions` shows before calling it a defect.
- **A dirty tree seen from Windows may be false** (file modes). Look from WSL.

## Done means here
- Every stop line is a row in the tracker with its state, reason and what unblocks it. Every answer of the owner is quoted
  with where it was given and the decision it led to. Every claim relayed was checked this session, or the unchecked half
  is named.
- Your commits (`chief-of-staff: …`, explicit paths) are pushed after the checks, the push reported.
