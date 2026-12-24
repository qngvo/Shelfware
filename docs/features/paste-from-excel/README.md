# Paste from Excel

**Status:** Designing · **Updated:** 2026-12-24 · **Branch:** `feature/paste-from-excel`

## What and why
A banker copies cells in Excel and pastes them on a slide: as a new table, or into the cells of a table that is there. Today Shelfware refuses this. Numbers are at stake, so no number may change, move to another column or lose its minus sign without the user seeing it.

## Scope
- In: Excel cells as a new table; Excel cells into an existing table; copy, cut and paste of cells inside Shelfware.
- Out for now: full numbers behind the shown ones, a link to the workbook, a check of totals, paste into charts, merge and split.

## Decisions
- 2026-12-23 — Comes first after the P0 list of "Edit like PowerPoint", with its own design. User.
- 2026-12-24 — Paste brings the number as Excel shows it. Opening the Excel file, for full numbers and their source, comes later. An add-in for Excel is not built — a web page never gets the full number. User.
- 2026-12-24 — A new table takes its look from the deck, and bold, total lines, merged cells, indents and alignment from Excel. User.

## Progress
- 2026-12-24 — Known what Excel puts on the clipboard, what Chrome passes on, and what PowerPoint does with it — proof: asked the desktop programs with about 30 kinds of invented cells, see `what-excel-gives.md`.

## Next step
The user approves `2026-12-24-design.md`, or changes one of the six calls at its end. Then write the build plan (superpowers:writing-plans). No code before that.

## Where it lives
- Design: `2026-12-24-design.md` · Facts: `what-excel-gives.md`
- Code today: `shelfware/lib/converter/clipboard.ts` (refuses the cells), `editTable.ts`, `shelfware/components/converter/SlideTable.tsx`, `useObjectClipboard.ts`
