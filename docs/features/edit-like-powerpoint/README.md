# Edit like PowerPoint

**Status:** Waiting for merge (step 6 of 7; steps 1 to 5 are merged) · **Updated:** 2026-12-24 · **Branch:** `feature/words-in-text`

## What and why
A PowerPoint user edits a slide in Shelfware by muscle memory: select several objects, move, group, copy, paste, zoom, right-click, with the same keys and mouse habits.

## Scope
- In: selection, view, move and resize, groups and layer order, clipboard, text editing, right-click menus, undo.
- Out for now: slide show, animations, comments, working together live, slide masters, connectors, video. Paste from Excel comes first after the P0 list, with its own design.

## Decisions
- 2026-12-23 — Gap analysis first, no code before approval — User.
- 2026-12-23 — P0 list, build order and recommendations approved: Shift+arrow will resize as in PowerPoint (step 3); a letter key on a selected text box keeps doing nothing; paste from Excel comes first after P0. User.
- 2026-12-23 — Extend our own editor, no canvas library; learn from open-source editors. User. Decision 9 in `docs/decisions.md`.
- 2026-12-23 — A number in the side panel counts on Enter, Tab or a click elsewhere, and goes to the object it was typed for. Learned from Excalidraw. In the table toolbar, leaving the size field without Enter still changes nothing, as designed there: a click on another cell changes what is selected. Engineering.
- 2026-12-23 — Quick changes of the same kind, less than a second apart, are one Undo step: a held arrow key, letters in a chart title, shades of a color. Engineering.
- 2026-12-23 — Undo and Redo go to the slide they change and select the object. They find it by comparing the slides before and after, so nothing extra is stored. If many slides changed at once, the screen stays where it is. Engineering.
- 2026-12-23 — A font picked with the mouse gives the keys back to the slide, as in PowerPoint. Picked with the keyboard, the list keeps them. Engineering.
- 2026-12-23 — Ctrl+S works on every page, also while typing. A new deck gets its identity before the first save starts, so fast repeats give one deck. Engineering.
- 2026-12-23 — A selection box takes only what is fully inside it, as PowerPoint does. A text counts by its letters, because its box is often wider than what the user sees. Engineering.
- 2026-12-23 — Several objects are one frame: they move, nudge and scale together. Text keeps its size, as in a PowerPoint group. Engineering.
- 2026-12-23 — The corner of a picture always keeps the proportions, also when the picture is one of several. The side squares still stretch it. Engineering.
- 2026-12-23 — Objects can hang over the edge of the slide, but a strip of 0.25" of each always stays on it: what is outside cannot be seen, so nothing may get lost there. Engineering.
- 2026-12-23 — A finger drags only an object that is selected. Else it scrolls the page. Engineering.
- 2026-12-23 — While the "Original" view is open, no key changes the slide behind it. Before, Delete there removed a selected object that nobody could see. Engineering.
- 2026-12-23 — A selection box takes every object it touches, also only in part. User. This reverses "only what is fully inside" above, and is different from PowerPoint on purpose. A text still counts by its letters, and a diagonal line only where it is drawn.

- 2026-12-23 — Copied objects stay in this browser, in the same storage as the decks. The clipboard gets a ticket and the words of the text boxes. So no web page can slip in a false object, no client data other than those words lands in the clipboard history of Windows, and copying to a second Shelfware tab works. Engineering.
- 2026-12-23 — Paste in the menu brings only what was copied in this tab. If another program was used since then, it asks for Ctrl+V: a web page may open the clipboard only with the keys. It never pastes something old. Engineering.
- 2026-12-23 — With cells of a table selected, Ctrl+C and Ctrl+X take nothing, clear nothing, and say so. In the menu the commands read "Copy table", "Delete table". Text from outside does not land on top of the table. Copying cells comes with paste from Excel. Engineering.
- 2026-12-23 — Cells from Excel or Word are not pasted, with a message: as loose text, the numbers would lose their columns. Engineering.
- 2026-12-23 — A copy keeps its place on another slide. Where the same object lies already, it goes 0.2" to the right and down. Ctrl+D again repeats the last distance, as in PowerPoint. Engineering.
- 2026-12-23 — Ctrl+drag copies if Ctrl is held when the mouse lets go. It starts after 8 pixels, so a shaky Ctrl+click leaves no hidden copy. A copy never lies exactly on its original. Engineering.
- 2026-12-23 — One step forward or back passes one object that can be seen. Engineering.
- 2026-12-23 — Shift+arrow resizes from the middle, 0.1" for each key (with Ctrl 0.02"); an arrow moves 0.05" (with Ctrl 0.01"). A picture keeps its proportions. PowerPoint resizes from the middle too ([Indezine](https://www.indezine.com/products/powerpoint/learn/shapes/shift-key-fun.html)); the size of its steps was not checked. Engineering.
- 2026-12-23 — A new text box opens for typing at once and goes away without an Undo step if nothing is typed. From the button it goes to an empty spot near the middle, from the menu to the mouse. Engineering.
- 2026-12-23 — Pictures: PNG and GIF stay as they are, all others are drawn again. PNG and GIF of more than 4000 pixels too. PowerPoint ignores the note "turn me" in a phone photo, so the photo would lie on its side in the file (checked in desktop PowerPoint). Engineering.
- 2026-12-23 — Tab goes to the next object only when one is selected. Else it goes through the buttons of the page, for people who use no mouse. In the last cell of a table, Tab stays there. Engineering.
- 2026-12-23 — A chart on the slide has no white background any more, and the hole of a doughnut is open: the file never had them. With layer order it began to matter, because the slide hid what PowerPoint shows. Engineering.
- 2026-12-23 — A group has no record of its own: each object names the groups it is in, from the outermost to the innermost. So a group cannot exist without objects, its frame is always right, and a deck saved before needs no change. Engineering.
- 2026-12-23 — Groups follow desktop PowerPoint, which was asked for each case: groups inside groups are possible and Ungroup opens only the outer one; a group with one object left is no group any more; a new group lies where its topmost object was; an object in a group changes its order only inside the group; a copy with Ctrl+D stays in the group; a part of a group cannot be grouped again; a group is aligned as one object. Engineering.
- 2026-12-23 — Hidden objects stay in their group and go along with it, but set no frame and no limit: nobody can see them, and the file does not have them. PowerPoint counts them in the frame. Engineering.
- 2026-12-23 — A second click goes straight to the object, also through inner groups. A part of a group is never selected together with something else: then the whole group is. Engineering.
- 2026-12-23 — A selected group has the blue frame of a selected object, once around all of it. While the user works inside, the dashed frame that several objects have goes around the group. Engineering.
- 2026-12-23 — Group and Ungroup are shown only where one of them does something. If a table is selected too, nothing is grouped and a message says why. Engineering.
- 2026-12-23 — One object of a group, pasted with Ctrl+V, is on its own. Not checked in PowerPoint. Engineering.
- 2026-12-23 — Cards from the HTML stay loose objects. The converter does not group them on its own; the user groups with Ctrl+G. User. This closes question C of the spec.
- 2026-12-23 — Zoom goes from 25% to 400%, and 100% is the real size (96 pixels for one inch). Below 25% nothing on a slide can be hit. Ctrl + and − go through 15 fixed steps, the wheel changes about 16% for each notch, a pinch follows the fingers. Engineering.
- 2026-12-23 — "Fit" is the full slide in the room that is there, in width and height, and it is what the app starts with. The limit of 920 pixels is gone: on a big screen the slide is much bigger. In a low window it is a little smaller than before, so that all of it can be seen above the zoom control. Engineering; the bigger slide is in the approved spec.
- 2026-12-23 — With the mouse, the point under it stays where it is, also at a corner of the slide. With keys and buttons, what is selected stays in view, else the middle. A text counts by its letters. Engineering.
- 2026-12-23 — Another slide keeps zoom and place. "Original" shares them with the PPTX Preview, so switching between the two shows the same spot. "Compare" always shows both slides in full, without zoom. Another file starts at Fit. Zoom is not saved and is no Undo step. Engineering.
- 2026-12-23 — While a slide is shown, the browser never zooms the page, also with the mouse over a panel or while typing. Ctrl+0 stays with the browser: it brings back a page that is zoomed already. Engineering.
- 2026-12-23 — Zoomed in, the arrow keys move and resize in smaller steps. User. A step looks the same on the screen from 100% up: at 200% it is half as much of the slide, at 400% about a quarter. At 100% and below it is as before. The steps are full thousandths of an inch, so the space between several objects does not change. Engineering.
- 2026-12-23 — Snapping counts 8 pixels on the screen at every zoom, as in Excalidraw. At the size the slide had before, that is the same 0.12". Engineering.
- 2026-12-23 — Space alone selects the object that has the focus when the key goes up, no longer when it goes down. Held, it moves the slide with the mouse. Engineering.
- 2026-12-23 — Frames, squares, guide lines and the size label are drawn over the slide and not in it. Inside, the browser makes no line thinner than one pixel of the slide, which is 4 pixels on the screen at 400%. A selected object that lies behind others now shows its full frame. Engineering.
- 2026-12-23 — A finger selects with a tap only. Before, a swipe that started on an object also selected it, and the next swipe moved it. Engineering.
- 2026-12-24 — With only a cursor in the text: inside a word the full word changes, at its start or end only what is typed next. Bold follows the first letter. Ctrl+Shift+> and < go through PowerPoint's list of sizes. All three read from desktop PowerPoint. The − and + in the toolbar change 1 point, as in the table toolbar. Engineering.
- 2026-12-24 — The text toolbar shows while the user types and for several objects, not for one text box that is only selected: it would cover the neighbors, and the side panel has the tools. Engineering.
- 2026-12-24 — While the user types, the text tools of the side panel change the selected words and leave them selected. Before, a click there ended the typing and changed the full box. Engineering.
- 2026-12-24 — A fixed line spacing grows with the biggest letters in the box, as in table cells. So one big figure makes the space between all lines of that box wider. Else it would lie over the line above. Engineering.
- 2026-12-24 — After a change of the look, the box keeps enough height for its text, in the same Undo step. Engineering.
- 2026-12-24 — Undo right after a change keeps the typing open and the words selected. Else the next key would change the full box. Engineering.
- 2026-12-24 — Ctrl+B, I, U, sizes and alignment also work in table cells, and on a table that is selected with other objects. In a table, bold on mixed cells still makes all of them bold, as designed there. Engineering.
- 2026-12-24 — The toolbar always shows the line spacing that the text has. Any number can be typed, or one chosen from the list. User. 1 is single spacing (1.2 times the letters), from 0.5 to 9.99, PowerPoint's limit. Next to the field stands what PowerPoint shows for it, such as "18.49 pt", because the file holds points. Engineering.

## Progress
- 2026-12-23 — Gap analysis written — proof: each interaction tried in the running app with real mouse and keyboard events (Chrome), for every object type. 24 gaps are P0; 6 of them are faults in tools that exist.
- 2026-12-23 — Step 1 built: gaps B1, B2, B4, B6, U1, U2 closed — proof: 30 tests of the full app (`tests/browser/app.test.ts`), 26 of them seen failing on the old behavior first, 4 guard what already worked; 11 tests for the rules; `npm run check` in parts, all 242 pass; the six gaps tried again in the running app.
- 2026-12-23 — Step 2 built: gaps B3, B5, S1, S2, T1, T2 closed. With it: straight moves with Shift, Ctrl keeps the middle, Esc cancels a drag, thin lines are easy to hit, a click beside the slide clears the selection — proof: 27 tests of the full app (`tests/browser/several-objects.test.ts`), 26 of them seen failing on the old app, 1 guards what already worked; 13 tests for the rules; `npm run check` in parts, all 283 pass; tried in the running app with mouse and finger; a full slide of 21 objects moves without a delay.
- 2026-12-23 — A moved card, a resized chart panel, objects over the left and right edge, and a table over the left edge look the same in desktop PowerPoint. Found on the way: the export library wrote a broken place for a table over the left or top edge. Fixed, with a test for every object type.
- 2026-12-23 — The selection box takes what it touches — proof: 3 tests of the full app and 2 for the rule, seen failing first; all 285 checks pass; tried on the KPI slide in the running app.
- 2026-12-23 — Step 3 built: gaps C1, C2, C3, N1, G2, M1, V3 closed. With it: text from outside, Tab, F2, resize with Shift+arrow, copy to a second tab — proof: 57 tests of the full app (`tests/browser/copy-paste-order.test.ts`), 49 of them seen failing first, 8 guard what already worked; new tests for the rules; `npm run check` in parts, all 371 pass; tried in the running app with its real look, also at phone size.
- 2026-12-23 — Pasted logo, dropped phone photo, new text box, pasted text, copied card, copied table and changed layer order look the same in desktop PowerPoint. Found on the way and fixed: white behind charts (see Decisions), and a line break from PowerPoint, pasted while typing, that made the exported file invalid.
- 2026-12-23 — Step 4 built: gap G1 closed. A KPI card moves, resizes, copies and changes its order as one, and one number in it can still be corrected — proof: 28 tests of the full app (`tests/browser/groups.test.ts`), 26 of them seen failing first, 2 guard what already worked; tests for the rules and for the file; `npm run check` in parts, all 447 pass; tried in the running app with its real look, with mouse and finger.
- 2026-12-23 — Desktop PowerPoint opens the file without a repair, sees each group, moves it as one and ungroups it. The slide looks the same before and after. Tried with groups in groups, over the left and top edge, with a chart, flat lines, a gradient with a border, and hidden objects. Slide and PowerPoint compared side by side: the same.
- 2026-12-23 — Step 5 built: gaps V1 and V2 closed, the limit of 920 pixels gone, a drag to the edge scrolls, finer key steps when zoomed in — proof: 55 tests of the full app with its real look (`tests/browser/zoom.test.ts`, `zoom-editing.test.ts`), tests for the rules; the checks of `npm run check` in parts, all 520 tests pass; tried in the running app at 25%, 100% and 400%, in a small and a large window, and on a simulated phone with a finger. Compared with the live site at six window sizes: where the slide was not limited to 920 pixels, everything is in the same place, within a few pixels.
- 2026-12-23 — The exported file has the same content at every zoom: exported at Fit, 25% and 400% in the running app, and all parts compared.
- Unproven for zoom: a pinch on a real trackpad (tested with the signal that Chrome sends for it), and Safari, where a pinch probably still zooms the page.
- 2026-12-24 — Step 6 built: gap X1 closed. With it: strikethrough, line spacing, vertical position, sizes and alignment by key, one look for several objects — proof: 31 tests of the full app with its real look (`tests/browser/words.test.ts`), 25 of them seen failing first, 6 guard what worked already when they were written; 13 tests for the rules; `npm run check` in parts, all 565 pass; tried in the running app at 68% and 400%, with a group too.
- 2026-12-24 — In desktop PowerPoint, bold, italic, underline, strikethrough, color, size and font are on exactly the words that were chosen, and the slide looks the same.
- 2026-12-24 — Line spacing can be seen and typed — proof: 5 tests of the full app, 4 of them seen failing first, and 2 for the rules; all 572 checks pass; the typed 1.4 is "exactly 21.42 pt" in desktop PowerPoint, and a new text box is single there and here.
- Unproven: Safari, Firefox, Mac, real client decks. For groups also: a change by the AI to objects in a group (the rule behind it is tested, the chat was not).

## Known and open
- The side panel and the size label show two decimals. A very fine step at 400% (0.003") may not show there, though the object moves.
- A font list that is opened with the mouse and closed without a choice keeps the arrow keys until the next click.


## Next step
The user says yes or no to the merge of step 6. Then step 7: bullets (spec, section 8). It starts with a short trial: is our own typing code strong enough?

## Where it lives
- Spec: `INTERACTION_SPEC.md` · Plans: `2026-12-23-step-1-plan.md`, `2026-12-23-step-2-plan.md`, `2026-12-23-step-3-plan.md`, `2026-12-23-step-4-plan.md`, `2026-12-23-step-5-plan.md`, `2026-12-24-step-6-plan.md`
- Code: `shelfware/lib/converter/shortcuts.ts` (all commands and their keys, except those of table cells), `groups.ts` (who belongs together, what a click selects), `slideObjects.ts` (layer order, copies, new objects, group and ungroup), `pptxGroups.ts` (groups in the file), `clipboard.ts` (what may come in), `editorUtils.ts` (`placeOfChange`, `createStepNamer`, `changeElements`), `transform.ts` (move and resize rules), `zoom.ts` (rules for zoom and scrolling), `textLook.ts` (how text looks and changes), `shelfware/components/converter/SlideStage.tsx` (the grey area: zoom, place, zoom control), `scrollArea.ts` (scrolls something into view), `useSlidePointer.ts` (all dragging on the slide), `trackPointer.ts` (follows the pointer, scrolls at the edge), `useSlideText.ts` (typing and selected words), `FloatingBar.tsx` (parts of both toolbars), `TextToolbar.tsx`, `NumberField.tsx`, `RightClickMenu.tsx`, `useObjectClipboard.ts`, `readPicture.ts`, `ConverterApp.tsx` (`run` does every command)
- Tests: `shelfware/lib/converter/shortcuts.test.ts`, `editorUtils.test.ts`, `transform.test.ts`, `slideObjects.test.ts`, `clipboard.test.ts`, `groups.test.ts`, `pptxGroups.test.ts`, `zoom.test.ts`, `textLook.test.ts`, `shelfware/tests/browser/app.test.ts`, `several-objects.test.ts`, `copy-paste-order.test.ts`, `groups.test.ts`, `zoom.test.ts`, `zoom-editing.test.ts` and `words.test.ts` (these seven run the full app; the last three with its real look, see `realStyles` in `open-browser.ts`)
- Patterns set here: `.claude/rules/deck.md`
