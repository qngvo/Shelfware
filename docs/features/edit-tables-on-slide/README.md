# Edit tables on the slide

**Status:** Done · **Updated:** 2026-12-23 · **Branch:** merged

## What and why
A banker changes a table where they see it: column width, row height, shading, borders, text look, rows and columns. No return to the HTML file, and no repair in PowerPoint after export. Before this, only the words in a cell and the size of the whole table could change.

## Scope
- In: select cells, drag lines, distribute, format cells or single words, shading, borders, add and delete rows and columns.
- Out for now: charts, merge and split cells, paste from Excel, make a new table.

## Decisions
- 2026-12-23 — Tables, not charts — the first message said "charts", but the examples were table tools. User.
- 2026-12-23 — A toolbar floats above the table — tools are next to the work. User approved the proposal; the design compares it with two others.
- 2026-12-23 — A letter key on a selected cell does nothing; typing starts with a double-click or Enter — a key press by accident must not replace a number. Engineering, in the design.
- 2026-12-23 — Build it now, before any chart work — "I want tables feature first". This is the go for the design. User.
- 2026-12-23 — Changed from the design: the resize squares stay visible while cells are selected, so nothing that worked before needs an extra click. Engineering.
- 2026-12-23 — Changed from the design: "Delete row" is not offered when all rows are selected (the same for columns). To delete the table: select it whole and press Delete. Engineering.
- 2026-12-23 — Added to the design: a column picked at its strip is only that column, also under a merged header. If not, one click under a merged title would take the whole table. Engineering.
- 2026-12-23 — The branch is built on top of `fix/chart-numbers`, so that the user can test both together. Merging this branch also merges the chart fixes. Engineering.
- 2026-12-23 — The edges of a table snap when it is resized, with the same guide lines as when an object is moved. User.
- 2026-12-23 — Snapping goes to what the user sees. A text box is often much wider than its text (a short label can have a box that ends at the slide edge), so a text counts from its first to its last letter. This also holds for moving objects. Engineering.
- 2026-12-23 — All objects snap when they are resized, not only tables: they share the same squares. Lines inside a table snap to other objects, not to the middle of the slide. Alt switches snapping off. Engineering.
- 2026-12-23 — The toolbar goes away while the table is resized or moved: it covered the text that the user lines the table up with. Engineering.

## Progress
- 2026-12-23 — All tools of the design work on the slide: select, drag lines, fit, distribute, format cells or single words, shading, borders, add and delete rows and columns, Tab, shortcuts — proof: 24 tests for the rules (`editTable.test.ts`), 24 tests with a real mouse and keyboard (`tests/browser/edit-table.test.ts`), `npm run check` in parts, and 20 checks in the running app at two widths.
- 2026-12-23 — PowerPoint shows the same table — proof: one table edited in the app with ten kinds of changes, and four changes to a table with merged cells, next to the slide in desktop PowerPoint.
- 2026-12-23 — Tables that nobody touches are drawn exactly as before — proof: old and new drawing of the three templates with a table compared character by character. Import and export code did not change.
- 2026-12-23 — Snapping of table edges, column lines and row lines — proof: 6 tests for the rules, 11 with a real mouse (`tests/browser/snap.test.ts`), and in the running app the edge ended less than half a pixel from the text or line.
- 2026-12-23 — Fixed on the way: letting go of the mouse next to the table deselected it; a table made too low for its text had a frame that was lower than the table.
- Unproven: real client decks, very large tables, Safari and Firefox, touch screens.

## Next step
Paste from Excel, a new table and copying cells are built in [paste-from-excel](../paste-from-excel/README.md). The user decides if merge and split cells come next.

## Where it lives
- Design: `2026-12-23-design.md` · Plan: `2026-12-23-plan.md` · Clickable mockup of the look (throwaway code, not for the app): `2026-12-23-mockup.html`
- Code: `shelfware/lib/converter/editTable.ts` (what can change), `shelfware/components/converter/SlideTable.tsx` (draws and selects), `TableFrame.tsx` (lines, strips, grip), `TableToolbar.tsx`, `measureTable.ts`; snapping: `snapEdge` and `snapResize` in `shelfware/lib/converter/editorUtils.ts`, `measureText.ts`
- Tests: `shelfware/lib/converter/editTable.test.ts`, `shelfware/tests/browser/edit-table.test.ts`, `shelfware/tests/browser/snap.test.ts`
- Patterns set here: `.claude/rules/deck.md`
