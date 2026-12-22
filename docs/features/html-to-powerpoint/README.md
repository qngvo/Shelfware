# HTML to PowerPoint, with an editor

**Status:** Waiting for merge · **Updated:** 2026-12-22 · **Branch:** `feature/html-to-powerpoint`

## What and why
A banker opens an HTML deck (for example one made by an AI tool), corrects it in the browser, and downloads a PowerPoint file with real text, tables and charts. It carries over the user's SlidePress demo. It is the output end that the AI deck builder will need: the builder creates a deck, and gets this editor and export.

## Scope
- In: import, slide list, canvas editing, chart data, compare with original, footer with logo, font replacement, speaker notes, export of chosen slides, saving in the browser.
- Out for now: AI editing, saving to a server, sharing, transitions, named brand kits, files that draw with scripts (Tailwind from the web, Chart.js), pie and waterfall charts as real charts, use on a phone.

## Decisions
- 2026-12-22 — Carry SlidePress over as the first feature — it is a function Shelfware needs, and the story and design tools build on it. User.
- (from the demo) — A chart whose numbers cannot be read exactly stays blank, with a warning; a picture is optional — no guessed charts. User, in the SlidePress plan.
- 2026-12-22 — A chart value is only ever a number printed on the chart. No estimates from bar height or axis — the demo turned 71.4 into 69.67. Engineering.
- 2026-12-22 — The deck is the core record. Import creates it, export reads it — the AI builder can reuse both ends. Engineering.
- 2026-12-22 — Import and export run in the browser, not on the server — only a browser can measure page layout, and client files stay on the user's computer. Exception to "logic on the server"; the logic is in plain functions in `lib/`. Engineering.
- 2026-12-22 — Decks are saved in the browser (IndexedDB) until logins exist — no change to where client data is kept without the user's yes. Engineering.
- 2026-12-22 — No AI in this version. The demo sent each opened slide to Google in the background — the AI provider is not chosen (decision 6 in `docs/decisions.md`). Engineering.
- 2026-12-22 — Web fonts become Arial (the demo used Calibri) — same letter widths, so lines break in the same places. The user can replace fonts at export. Engineering.
- 2026-12-22 — Libraries: `pptxgenjs` (writes PowerPoint, also in the demo), `lucide-react` (icons); for tests `playwright-core`, `esbuild`, `jszip`. All free and open source, no service behind them. Engineering.

## Progress
- 2026-12-22 — The whole path works: open a file or sample, edit, reload, export — proof: 36 logic tests, 16 tests in real Chrome, a scripted run of the full journey, and the exported files opened in desktop PowerPoint, where the chart numbers were read back and slides compared with the originals.
- Unproven: PowerPoint on Mac, Keynote and Google Slides; Safari and Firefox; decks above about 10 slides; real client decks.

## What failed
- Hiding the second chart axis with the library's "hidden" setting — PowerPoint then ignores that axis and draws the margin line on the revenue scale. The axis must exist, without labels.
- Corner sizes as a ratio (as in the demo) — the library wants inches.
- Color blends stored at double size — 3.5 MB per file. Half size looks the same: 0.4 MB.

## Open questions
- Should an unread chart show its exact picture by default, instead of a blank space? — user.
- Which AI provider, and what may be sent to it? — user, in the deck builder design.

## Next step
User looks at the result and decides on the merge. After that: logins, teams and deal access, so decks can be saved and shared on the server (`lib/deck/store.ts` is the one file to replace).

## Where it lives
- Design: `2026-12-22-design.md`
- Code: `shelfware/lib/deck/` (record, edits, saving), `shelfware/lib/import-html/`, `shelfware/lib/export-pptx/`, `shelfware/components/`, `shelfware/app/`
- Tests: `shelfware/lib/**/*.test.ts` (`npm run test`), `shelfware/tests/browser/` (`npm run test:browser`; needs Chrome or Edge)
- Patterns set here: `.claude/rules/deck.md`
