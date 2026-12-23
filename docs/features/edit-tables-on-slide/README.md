# Edit tables on the slide

**Status:** Designing · **Updated:** 2026-12-23 · **Branch:** `feature/table-editing`

## What and why
A banker changes a table where they see it: column width, row height, shading, borders, text look, rows and columns. No return to the HTML file, and no repair in PowerPoint after export. Before this, only the words in a cell and the size of the whole table could change.

## Scope
- In: select cells, drag lines, distribute, format cells or single words, shading, borders, add and delete rows and columns.
- Out for now: charts, merge and split cells, paste from Excel, make a new table.

## Decisions
- 2026-12-23 — Tables, not charts — the first message said "charts", but the examples were table tools. User.
- 2026-12-23 — A toolbar floats above the table — tools are next to the work. User approved the proposal; the design compares it with two others.
- 2026-12-23 — A letter key on a selected cell does nothing; typing starts with a double-click or Enter — a key press by accident must not replace a number. Engineering, in the design.

## Next step
The user approves the design. Then write the build plan.

## Where it lives
- Design: `2026-12-23-design.md` · Clickable mockup of the look (throwaway code, not for the app): `2026-12-23-mockup.html`
