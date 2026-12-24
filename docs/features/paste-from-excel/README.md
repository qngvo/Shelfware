# Paste from Excel

**Status:** Designing · **Updated:** 2026-12-24 · **Branch:** `feature/paste-from-excel`

## What and why
A banker copies cells in Excel and pastes them on a slide: as a new table, or into the cells of a table that is there. Today Shelfware refuses this. Numbers are at stake, so no number may change, move to another column or lose its minus sign without the user seeing it.

## Scope
- In: Excel cells as a new table; Excel cells into an existing table; copy, cut and paste of cells inside Shelfware.
- Out for now: open in the design.

## Decisions
- 2026-12-23 — Comes first after the P0 list of "Edit like PowerPoint", with its own design. User.

## Progress
- 2026-12-24 — Known what Excel puts on the clipboard, what Chrome passes on, and what PowerPoint does with it — proof: asked the desktop programs with about 30 kinds of invented cells, see `what-excel-gives.md`.

## Open questions
- Which way to build it: paste only, read the Excel file, or an Excel add-in — the user.
- What a new table looks like: the look of the deck, or of Excel — the user.

## Next step
The user picks the way to build it. Then write the design.

## Where it lives
- Facts: `what-excel-gives.md`
- Code today: `shelfware/lib/converter/clipboard.ts` (refuses the cells), `editTable.ts`, `shelfware/components/converter/SlideTable.tsx`, `useObjectClipboard.ts`
