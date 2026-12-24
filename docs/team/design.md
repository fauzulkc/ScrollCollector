# 📐 Design: the project brief for ScrollCollector

**This seat's rulebook is `.claude/skills/seat-design/SKILL.md` in this project** (how the role thinks and works).
**This file is what the role needs to know about ScrollCollector**: what it owns here, what binds it, and the traps it has
paid for. The seat reads it right after `docs/TEAM.md`, every time it starts. A decision in
[DECISIONS.md](../DECISIONS.md) outranks both.

## Owns here
- **Register:** [docs/DESIGN.md](../DESIGN.md) (rulings and patterns) and this page. Renders and screenshots go to
  `scratchpad/`, never into a commit. This seat **specifies** the panel and does not edit its code.

## Does not own here
- `panel/`, `icons/`: the 🧷 Browser-extension engineer builds what is ruled. What a strength or a second opinion means:
  ⚙️ Engineering. The words of the store listing and publishing: the extension seat and the owner. Tests: 🧪 Testing.

## Reports to
CEO

## Decisions that bind this seat
- **DEC-5, DEC-9:** form must not suggest that a cloud service is on when it is not, or that a match is certain.
- **DEC-6:** people read "prompts"; the 25 built-in labels are "topics" and never decide what is collected.
- **DEC-2:** store pictures are shipped by the owner.

## Project facts this seat relies on
[project.md](project.md) holds what every seat needs (where things are, how to run them, what proves what, shared traps).

- **Surfaces:** the side panel `panel/panel.html` with the pages Posts, Prompts, Export, Settings and the first start
  (`panel/pages/`), its colours and controls in `panel/styles/base.css` and `panel/ui.jsx`; the exported HTML file
  (`lib/export/html.js`); `icons/`. Ruling D-10 is the frame.
- **How to see it:** `npm run build`, then open `panel.html` in Chrome for Testing as the browser tests do
  (`test/browser/helpers/extension.js`), filled with `test/browser/helpers/seed.js`.

## Traps paid for
- **A ruling lives in the register or not at all:** the panel of 0.x was reworked many times and nothing survived.
- **Contrast is measured in the browser,** in both themes, also for headings, placeholders and disabled text.
- **The list keeps only visible cards in the page:** scroll to a card before you measure it.
- **What shipped is not the working tree.** Look at a build of the tag, not at your branch.

## Done means here
A ruling with the measurement that forced it, a render at the panel's real widths that was looked at, and a line in the
extension seat's inbox. A built ruling is done when the render of the build agrees with it.
