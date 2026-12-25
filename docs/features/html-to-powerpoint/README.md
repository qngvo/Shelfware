# HTML to PowerPoint, with an editor

**Status:** Done · **Updated:** 2026-12-25 · **Branch:** merged

## What and why
A banker opens an HTML deck (for example one made by an AI tool), corrects it in the browser, and downloads a PowerPoint file with real text, tables and charts. It is the user's SlidePress demo, carried over with the same screens. It is the output end that the AI deck builder will need: the builder creates slides, and gets this editor and export.

## Scope
- In: everything SlidePress has. Converter, Decks, Templates and Guide pages; slide list, layers, inspector, wireframe, compare and original views; "Edit AI" tab; export with transitions, font mapping, footer and brand kits.
- Out for now: saving to a server, sharing, files that draw with scripts (Tailwind from the web, Chart.js), pie, stacked and waterfall charts as real charts.

## Decisions
- 2026-12-22 — Carry SlidePress over as the first feature — it is a function Shelfware needs, and the story and design tools build on it. User.
- (from the demo) — A chart whose numbers cannot be read exactly stays blank, with a warning; a picture is optional — no guessed charts. User, in the SlidePress plan.
- 2026-12-22 — A chart value is only ever a number printed on the chart. No estimates from bar height or axis — the demo turned 71.4 into 69.67. Engineering.
- 2026-12-22 — Import and export run in the browser, not on the server — only a browser can measure page layout, and client files stay on the user's computer. Exception to "logic on the server"; the logic is in plain functions in `lib/`. Engineering.
- 2026-12-22 — Decks are saved in the browser (IndexedDB) until logins exist — no change to where client data is kept without the user's yes. Engineering.
- 2026-12-22 — **Make everything exactly like SlidePress; carry the entire code over if needed.** The redesigned screens were less friendly and looked worse. User. This reverses the first build: its screens, its own deck record, "no AI in this version" and "web fonts become Arial".
- 2026-12-22 — The name on screen is Shelfware. It is the only visible difference from SlidePress. Engineering.
- 2026-12-22 — Fixes under the screens are allowed when SlidePress loses or changes content: chart numbers, edits, footnote marks, line breaks in tables, hidden slides, photo backgrounds, accent bars, corner sizes in the file. Engineering.
- 2026-12-22 — The "Edit AI" tab is carried over with its Google Gemini code, but has no key, so it is off and nothing is sent. The provider choice stays open (decision 6 in `docs/decisions.md`). Engineering.
- 2026-12-22 — The silent AI check that SlidePress runs on every opened deck is carried over but switched off (`autoQaQc` in `storageRepository.ts`) — it sends a picture of each slide to Google and moves objects without telling the user. Engineering, until the user decides.
- 2026-12-22 — Libraries: `pptxgenjs`, `jszip` (write PowerPoint), `lucide-react` (icons), `@google/genai` (Gemini), all from SlidePress in the same versions; for tests `playwright-core`, `esbuild`. All free and open source. Engineering.
- 2026-12-22 — Text is edited on the slide with a double-click; the "Text content" box is gone — faster and more natural, as in PowerPoint. User.
- 2026-12-22 — Table cells are edited the same way — they had no way to change text at all. Engineering.
- 2026-12-22 — A double-click selects the word, and a figure such as $18.4M counts as one word — so that typing never leaves half a number. Engineering.
- 2026-12-22 — More fonts: 23 in place of 6, one list in `lib/converter/fonts.ts`. Only fonts that the browser can show and that Office has or downloads. Aptos is left out: browsers cannot show it. User asked for more; Engineering chose the list.
- 2026-12-22 — A font picked in the editor is the font in the PowerPoint file. The font choices in the export window replace only the four fonts that import uses (Calibri, Arial, Georgia, Consolas) — before, Verdana left as Calibri, and Cambria would leave as Georgia. Engineering.
- 2026-12-22 — A text box grows with its text while the user types, so the box in PowerPoint holds the same text. A one-line box starts to wrap at the edge of the slide. Engineering.
- 2026-12-22 — Tables are read, shown and exported with the user's v3 table code. For tables v3 wins; for everything else the current app wins. A cell holds styled runs, four borders and padding, measured in the browser. User.
- 2026-12-22 — Tables built from `<div>` blocks become real tables ("Convert layout tables" in Options, on by default). User. Blocks with a photo or round color blend behind them stay separate boxes, because a table cell holds one color. Engineering.
- 2026-12-22 — Arial and Times New Roman in the HTML keep their own font. User (v3).
- 2026-12-22 — One "Deck font" in the export window replaces the four choices (body, headings, serif, mono): a deck normally uses one font. It applies to all text, tables, charts and the footer. Default: "Keep original fonts". Old brand kits use their body font; a kit that never changed its fonts keeps original fonts. User. This replaces the decision above about the four fonts.
- 2026-12-22 — Calibri is shown as Calibri, or as Carlito (same letter widths) on a computer without it. User (v3).
- 2026-12-22 — Decks saved with old tables are converted when they are read, not by raising the database version: a tab that is still open with the old version would block the new one. They keep their old look; opening the HTML file again gives the better table. Engineering.
- 2026-12-22 — Changes to the v3 files: import endings; `textRuns.ts` keeps this app's newer text reading (footnote marks, blended colors); `tableCellText.ts` reads blended text colors. Nothing else. Engineering.
- 2026-12-22 — The box of a table is its size. Column widths and row heights only say how to share it (`fitTableToBox` in `editorUtils.ts`), on the slide, in PowerPoint and in the AI picture. So every way to resize works: handles, W and H boxes, Auto-Align, AI. User asked for the fix; Engineering chose the way.
- 2026-12-22 — Libraries for tests only: `jsdom`, `@types/jsdom`. User (v3).
- 2026-12-23 — A chart number field that is empty, or holds only a minus sign, changes nothing: the chart keeps its last number until a new one is typed. Before, that text became 0, and typing -3.5 stored 3.5. Engineering.
- 2026-12-23 — Each series in a chart has its own number format in the PowerPoint file (`setSeriesFormats` in `pptxExporter.ts`). The library allows only one per chart, so a margin of 18% beside revenue read "$18.0M" when the chart type was bar, line or area. Engineering.
- 2026-12-23 — Slide and PowerPoint take the rules for a pie or doughnut from one place, `lib/converter/pieChart.ts`: one color per slice (the first is the color the user picks), and label colors that can be read. User asked for the match; Engineering chose the way.
- 2026-12-23 — A pie shows one series. The side panel names the series it leaves out, and their numbers are not in the PowerPoint file: before, a reader could find them in the sheet behind the chart. Engineering.
- 2026-12-23 — A loss in a pie gets a slice, as PowerPoint does, and the side panel warns about it. Engineering.
- 2026-12-23 — Choosing a pie turns the legend on, because slices without names say nothing. The user can turn it off. Engineering.
- 2026-12-23 — The slide draws a chart where PowerPoint draws it: same size, scale, axis numbers, letters, names and legend. The file does not say where the parts go; PowerPoint decides when it opens the file. So its rules were measured and are in `lib/converter/chartLayout.ts`, with the measured places as tests. User asked for the match; Engineering chose the way. It replaces the look of the charts from SlidePress.
- 2026-12-23 — The file was not bent to the slide: PowerPoint's own layout stays, so a chart still behaves as usual when a banker edits it there. Engineering.
- 2026-12-23 — An area has 30% of its color, on the slide and in PowerPoint. PowerPoint puts the numbers on the area, and on a solid one they could not be read. No line around it: it would run through the first and the last number. Engineering.
- 2026-12-23 — A number without a stored format is printed as it is, on the slide and in PowerPoint. Before, a 5 read "5." in the file, and 12.25 read 12.3 on the slide. Engineering.
- 2026-12-25 — The Decks, Templates and Guide pages have their own folders beside `converter/`, which is for the slide editor only — each page can grow without filling the editor folder. User. One folder per page, not one `pages/` folder; the editor files stay in one folder, because they depend closely on each other. Engineering.

## Progress
- 2026-12-22 — First build with redesigned screens. Rejected by the user. It is in the branch history (commits `570e6f4` to `0ec4ff2`).
- 2026-12-22 — SlidePress carried over — proof: the same 24 screens were captured in both apps and compared pixel by pixel. Before the name change they were the same, apart from a banner caught at another moment and one shorter error text. After it, only the header and texts with the name differ. All 5 templates convert to the same objects.
- 2026-12-22 — Edits survive a refresh, Save and Open, the speaker notes tick, and (with Undo) an option change; SlidePress lost them in all four — proof: scripted run in Chrome.
- 2026-12-22 — Chart numbers read back from the exported file in desktop PowerPoint match the source, including a margin line over revenue, two companies side by side, and a loss year.
- 2026-12-22 — Double-click to edit text boxes and table cells; bold and color inside the text stay; one Undo takes back one edit — proof: 9 tests with a real mouse and keyboard (`tests/browser/edit-text.test.ts`), and three edited slides opened in desktop PowerPoint.
- 2026-12-22 — All 23 fonts show as themselves in desktop PowerPoint on the user's PC — proof: one line per font, looked at.
- 2026-12-22 — Tables v3 — proof: v3's own 22 tests; all templates exported before and after and compared in desktop PowerPoint: slides without a table convert to the same objects and look the same, tables gained bold words, line breaks, labels, captions and correct lines. 15 checks clicked through in the real app, with a draft, a deck and brand kits in the old format.
- 2026-12-22 — A resized table has the same size in the PowerPoint file, with columns and rows in proportion — proof: a test that drags the corner and reads the file; tables that were not resized export exactly as before. Not looked at in desktop PowerPoint yet: it was in use.
- 2026-12-23 — Horizontal bar charts show every series, the legend, and losses to the left of zero, as in the PowerPoint file. In the file, a loss no longer covers the year next to it — proof: 5 tests in `tests/browser/chart-numbers.test.ts`; four charts drawn in the app and in desktop PowerPoint, side by side; a one-series bar chart looks exactly as before.
- 2026-12-23 — Pie and doughnut charts have the same slices, colors, numbers and names on the slide and in PowerPoint — proof: 6 tests in the same file; seven pies and doughnuts, and a line, area and column chart with a margin, drawn in the app and in desktop PowerPoint.
- 2026-12-23 — Charts on the slide match PowerPoint — proof: 735 charts exported and measured in desktop PowerPoint, in many sizes, with titles, legends, losses, margin lines and long names. The rules were learned from 495 of them. Of 240 new random charts, 236 were right at first; the four others showed three small gaps, now closed. All axis scales are the same, and 711 of 735 plot areas are within 1.5 points. 16 new tests, `npm run check` in parts, all 387 pass. Slide and PowerPoint looked at side by side, also on the first template.
- 2026-12-25 — Pages moved to their own folders; nothing changed on screen — proof: the built app is the same file before and after, byte for byte; seven screens are the same, pixel by pixel; lint, type check, build and tests pass. On a busy computer a browser test can fail by a timeout and pass when run again: "the menu works with the keyboard" and "a table cannot be in a group" each did so once.
- Known and open: a very small chart (about 2.5" wide) with long turned names, or less than 1.8" high with a legend of three rows, is up to 11 points off.
- Unproven: v3 tables on real client decks.
- Unproven: the five fonts that Office downloads (Lato, Montserrat, Open Sans, Poppins, Roboto) on another PC or on Mac.
- Unproven: "Edit AI" with a real key; PowerPoint on Mac, Keynote and Google Slides; Safari and Firefox; long decks; real client decks.

## What failed
- Redesigning the screens instead of carrying them over — the user had already built and liked the design. Ask before changing how something looks.
- Hiding the second chart axis with the library's "hidden" setting — PowerPoint then ignores that axis and draws the margin line on the revenue scale. The axis must exist, without labels.
- Corner sizes as a ratio (as in the demo) — the library wants inches.

## Open questions
- Which AI provider, and what may be sent to it? This decides "Edit AI" and the silent check. — user.
- Should an unread chart show its exact picture by default, instead of a blank space? — user.

## Next step
Logins, teams and deal access, so decks can be saved and shared on the server (`ConverterRepository` in `lib/converter/storageRepository.ts` is the part to replace).

## Where it lives
- Design of the first build: `2026-12-22-design.md` (mostly replaced, see its Outcome line)
- Code: `shelfware/components/converter/` (slide editor), `shelfware/components/decks/`, `templates/` and `guide/` (the other pages; `ConverterApp.tsx` still holds the menu and switches between them), `shelfware/lib/converter/` (logic; `chartLayout.ts` holds the chart rules of PowerPoint), `shelfware/app/api/` (AI routes)
- Tests: `shelfware/lib/converter/*.test.ts` (`npm run test`), `shelfware/tests/browser/` (`npm run test:browser`; needs Chrome or Edge)
- Patterns set here: `.claude/rules/deck.md`, `.claude/rules/components.md`
