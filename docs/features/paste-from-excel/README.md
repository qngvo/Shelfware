# Paste from Excel

**Status:** Done · **Updated:** 2026-12-25 · **Branch:** merged

## What and why
A banker copies cells in Excel and pastes them on a slide: as a new table, or into the cells of a table that is there. Today Shelfware refuses this. Numbers are at stake, so no number may change, move to another column or lose its minus sign without the user seeing it.

## Scope
- In: Excel cells as a new table; Excel cells into an existing table; copy, cut and paste of cells inside Shelfware.
- Out for now: full numbers behind the shown ones, a link to the workbook, a check of totals, paste into charts, merge and split.

## Decisions
- 2026-12-23 — Comes first after the P0 list of "Edit like PowerPoint", with its own design. User.
- 2026-12-24 — Paste brings the number as Excel shows it. Opening the Excel file, for full numbers and their source, comes later. An add-in for Excel is not built — a web page never gets the full number. User.
- 2026-12-24 — A new table takes its look from the deck, and bold, total lines, merged cells, indents and alignment from Excel. User.
- 2026-12-24 — Design approved, with the six calls at its end. User.
- 2026-12-24 — The text of Excel sets the size of the block. Empty cells past the last used cell are no part of it: a selection that is too large empties nothing and adds no rows. Engineering.
- 2026-12-24 — Before the text of a new table gets smaller, the space between its rows gives way. Engineering.
- 2026-12-24 — A filled table may get wider than the slide, and the note says so: better than numbers that run into each other. Engineering.
- 2026-12-24 — A struck-out number stays struck out. Else an old number looks valid. Not in the approved design. Engineering.
- 2026-12-24 — A picture or chart over the cells is not pasted, and a red note says so. Not in the approved design. Engineering.
- 2026-12-24 — Text that nobody could read on the slide, such as white on white from a table of a dark slide, becomes dark or white. Engineering.
- 2026-12-24 — A note lasts as long as its numbers are on the slide, also over Undo and Redo. "Dismiss" closes only the message that is shown. Engineering.
- 2026-12-24 — One cell or one column without Excel's own mark in the HTML is text: many mails place their text with a table. Engineering.
- 2026-12-24 — One cell copied in Excel goes in at the cursor by our code, not by the browser: Excel ends it with a new line. There, a red negative takes the color of the text around it; the red note names it. Engineering.
- 2026-12-24 — Copied inside Shelfware, a number without a sign keeps a red color, because it can be the only sign that it is negative. Other colors stay behind. Engineering.

## Progress
- 2026-12-24 — Known what Excel puts on the clipboard, what Chrome passes on, and what PowerPoint does with it — proof: asked the desktop programs with about 30 kinds of invented cells, see `what-excel-gives.md`.
- 2026-12-24 — Build plan written: six tasks, test first.
- 2026-12-24 — Built: a new table from Excel cells, Excel cells into a table, copy and cut of cells, notes and refusals — proof: 34 tests of the full app (`tests/browser/paste-cells.test.ts`) and about 75 for the rules, nearly all seen failing first; samples from real Excel; 4,000 random blocks, no word moved, changed or lost, and every changed number caught.
- 2026-12-24 — Real Excel, Chrome with the production build, and back to Excel: numbers, signs, places and notes right, also with `###`, a chart over the cells and a selection that is too large. New and filled tables look the same in desktop PowerPoint. Decks that nobody touches export as before.
- 2026-12-24 — A fresh review led to 14 fixes, most of them in the notes, each with a test that failed first. The check with real Excel found two more: a selection larger than the data was refused, and a chart hid the format of the cell under it. Fixed too.
- Unproven: Mac, Safari, Firefox, Excel in another language or in the browser, Google Sheets, real client workbooks.

## Known and open
- 75 × 75 cells with a line on every second row take about 7 seconds. Normal tables take no time that one can feel.
- A header over two rows, such as "Actual" and "Budget" over years, counts as one header row. Only the look is affected.
- The same words pasted again make an Undo step that changes nothing.
- A cell that begins with one lone quote sign can swallow the cell next to it when it is pasted into Excel. By the rules of Excel's text; not tried.
- A new table lands in the middle of the slide, also over a table that is there, as in PowerPoint. Its cells without shading let the other table show through until it is moved.

## Next step
Nothing is open here. The user decides what comes next. Suggested: put a new table into free space on the slide, a check that totals add up as shown, or the next item of the spec (line ends, rotation, slide list).

## Where it lives
- Design: `2026-12-24-design.md` · Plan: `2026-12-24-plan.md` · Facts: `what-excel-gives.md` · Real samples from Excel, invented numbers: `shelfware/tests/browser/fixtures/excel-samples.json`
- Code: `shelfware/lib/converter/readCells.ts` (reads and compares the two versions), `pasteNote.ts` (what the user reads), `newTable.ts` (look and size of a new table), `editTable.ts` (`putCells`, `widenToWords`, `cutOut`, `blockOf`), `clipboard.ts` (the door), `shelfware/components/converter/useObjectClipboard.ts` (all copy, cut and paste events), `SlideTable.tsx` (`CellsHandle`), `ConverterApp.tsx` (`pasteCells`, `pasteInto`)
- Tests: `readCells.test.ts`, `pasteNote.test.ts`, `newTable.test.ts`, `editTable.test.ts`, `clipboard.test.ts` in `shelfware/lib/converter/`, and `shelfware/tests/browser/paste-cells.test.ts`
- Patterns set here: `.claude/rules/deck.md` (one clipboard door, one place for its events, a note for every number that can be misread)
