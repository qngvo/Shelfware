# Interaction spec: edit like PowerPoint

**Date:** 2026-12-23 · **Status:** approved on 2026-12-23: P0 list, build order, recommendations A and B, and no canvas library. C was decided on 2026-12-23: no

**Goal (user):** a PowerPoint user can edit a slide here by muscle memory.

## 1. The answer in short

- **One root cause explains most of the gap.** The editor was built to correct *one object at a time*. PowerPoint users work on *several objects at a time*. A converted slide makes this worse: one KPI slide has 21 loose objects, so one card is a box plus three separate texts. Drag the box, and the texts stay behind.
- **24 gaps are P0.** Six of them are faults in tools that already exist, not missing tools.
- **Keep our code. Do not add a canvas library** (section 7).
- **Seven steps.** Each one can be tried and merged alone (section 8).

### How this was checked
Every "works / partial / missing" below comes from the running app: Chrome, real mouse and keyboard events, one test slide with every object type and the first template. The code was then read to find the reason. PowerPoint's keys come from Microsoft's [shortcut list](https://support.microsoft.com/en-us/office/use-keyboard-shortcuts-to-create-powerpoint-presentations-ebb3d20e-dcd4-444f-a38e-bb5c5ed180f4) and [shapes list](https://support.microsoft.com/en-us/topic/keyboard-shortcuts-for-working-with-shapes-text-boxes-and-wordart-8b4743d7-579e-457b-9bf0-e556bd271639). Mouse habits marked † are common PowerPoint knowledge, not checked against a source.

Not checked: Safari, Firefox, Mac, a real touch screen, slides from real client decks.

### How gaps are ranked
Score = how often (1 rare, 2 most sessions, 3 all the time) × pain when missing (1 small, 2 slow way around, 3 blocks the work or harms the slide). **P0 = 6 or 9. P1 = 3 or 4. P2 = 1 or 2.** One exception, marked in the list: pasting from Excel.

## 2. The P0 list

### Broken today: the tool exists but does the wrong thing
| # | What happens | Score |
|---|---|---|
| B1 | **Font size: type 24, get 64.** Each key is applied at once: "2" becomes the minimum 6, then "4" makes 64. | 9 |
| B2 | **After the side panel, keys go wrong.** Pick a font, press Ctrl+Z: nothing happens. Press an arrow key: the *font* changes, without a warning. | 9 |
| B3 | **Several selected, only one moves.** Drag two selected boxes: the one under the mouse moves, the other stays. | 9 |
| B4 | **A picture cannot be dragged.** It stops after a few pixels: the browser starts its own picture drag. | 6 |
| B5 | **Arrow keys break the spacing of a selection near the slide edge.** One object stops at the edge, the others go on. In the test a gap of 1.67" became 1.38". | 6 |
| B6 | **Undo changes a slide you do not see.** Edit slide 1, go to slide 3, press Ctrl+Z: slide 1 changes, the screen stays on slide 3. | 6 |

### Missing today
| # | Area | Interaction | Score |
|---|---|---|---|
| S1 | Selection | Drag a box around objects to select them | 9 |
| S2 | Selection | Ctrl+A selects all objects (today: selects the words of the web page) | 6 |
| V1 | View | Zoom: Ctrl+scroll, trackpad pinch, Ctrl + and −, fit to window | 6 |
| V2 | View | Move around when zoomed: scroll, Space+drag, middle mouse button | 6 |
| V3 | View | Page Up and Page Down go to another slide | 6 |
| T1 | Transform | Picture corners keep the shape of the picture. Shift+corner does this for every object (today: only for pictures, and only with Shift) | 6 |
| T2 | Transform | Resize several objects, or a group, as one | 6 |
| G1 | Group | Ctrl+G and Ctrl+Shift+G. Click takes the group, a second click takes one object in it. A real group in the PowerPoint file | 6 |
| G2 | Order | Bring to front, send to back, one step forward, one step back | 6 |
| C1 | Clipboard | Ctrl+C, X, V for objects, on the same slide and to another slide | 9 |
| C2 | Clipboard | Duplicate: Ctrl+D and Ctrl+drag | 6 |
| C3 | Clipboard | Add a picture: paste a screenshot or logo, drop a file, or choose one | 6 |
| N1 | Insert | New text box. Today nothing can be added to a slide | 6 |
| X1 | Text | Format only the selected words: bold, italic, underline, size, color, font (today: works in tables only; in a text box the full box changes) | 9 |
| X2 | Text | Bullets: Enter makes the next bullet, Tab changes the level, turn on and off. Today each bullet is its own box, and a new line lies on top of the next bullet | 9 |
| M1 | Menu | Right-click menu for objects, several objects, the empty slide and the slide list (today: table cells only) | 6 |
| U1 | Undo | One action = one Undo step. Today each repeat of a held arrow key, each letter in a side panel field and each shade in the color picker is a step, and only 50 steps are kept | 6 |
| U2 | Keyboard | Ctrl+S saves the deck (today: the browser offers to save the web page) | 6 |

## 3. Every object × every action × every input

Three marks per cell: **mouse, keyboard, right-click**. ● works · ◐ partial · ○ missing · – does not apply in PowerPoint either, or nothing to do.

| Action | Text | Shape | Line | Picture | Table | Chart | Blank¹ | Several | Slide² |
|---|---|---|---|---|---|---|---|---|---|
| Select | ●◐○ | ●◐○ | ◐◐○ | ●◐○ | ●◐● | ●◐○ | ●◐○ | ◐○○ | ◐◐○ |
| Move | ●●– | ●●– | ●●– | **○**●– | ●●– | ●●– | ●●– | **○**◐– | ◐○○ |
| Resize | ●○– | ◐○– | ◐○– | ◐○– | ●○– | ◐○– | ●○– | ○○– | – |
| Rotate | ○○– | ○○– | ○○– | ○○– | – | – | – | ○○– | – |
| Copy, cut, paste | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ |
| Duplicate | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ●○○ |
| Delete | ●●○ | ●●○ | ●●○ | ●●○ | ●●○ | ●●○ | ●●○ | ●●○ | ◐○○ |
| Layer order | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | ○○○ | – |
| Group | ○○○ | ○○○ | ○○○ | ○○○ | –³ | ○○○ | ○○○ | ○○○ | – |
| Align, distribute | ●–○ | ●–○ | ●–○ | ●–○ | ●–○ | ●–○ | ●–○ | ●–○ | – |
| Edit what is in it | ●◐○ | ○○○ | – | ○–○ | ●●● | ◐–○ | ◐–○ | – | – |
| Change the look | ◐○○ | ◐–○ | ○–○ | ○–○ | ●●○ | ◐–○ | – | ○○○ | – |
| Create new | ○○○ | ○–○ | ○–○ | ○○○ | ○–○ | ○–○ | – | – | ○○○ |
| Undo, redo | ●●– | ●●– | ●●– | ●●– | ●●– | ●●– | ●●– | ●●– | ●●– |

¹ The dashed placeholder for a chart or diagram that could not be read. ² In the slide list at the left. ³ PowerPoint cannot group a table either ([Microsoft](https://support.microsoft.com/en-us/office/group-or-ungroup-shapes-pictures-or-other-objects-a7374c35-20fe-4e0a-9637-7de7d844724b)). We follow that rule, or the export would differ from the screen.

## 4. All gaps by area

**System** names the shared part each gap needs (section 6). "Step" is the build step (section 8). A P1 or P2 with a step number comes almost free with that step.

### Selection
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| Click an object; Shift or Ctrl+click adds and removes; click the empty slide clears; Esc clears | works | | | |
| S1 Drag a box to select | missing | P0 | Pointer | 2 |
| S2 Ctrl+A | missing | P0 | Commands | 2 |
| Click the grey area around the slide clears the selection | missing | P1 | Selection | 2 |
| Click *near* a thin line selects it. Today 2 pixels beside it is a miss | partial | P1 | Pointer | 2 |
| Tab goes to the next object. Today only an invisible focus moves | partial | P1 | Selection | 3 |
| Choose an object that is covered: possible in the Layers panel only | partial | P2 | Selection | |
| Outline when the mouse is over an object | missing | P2 | Pointer | |
| Layers panel: drag to change order, rename, lock | missing | P2 | Commands | |

### View
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| V1 Zoom, to the place under the mouse | missing | P0 | View | 5 |
| V2 Move around | missing | P0 | View | 5 |
| V3 Page Up, Page Down | missing | P0 | Commands | 3 |
| The slide is never wider than 920 pixels, also on a big screen | partial | P1 | View | 5 |
| Drag to the edge scrolls when zoomed | missing | P1 | View + Pointer | 5 |
| Rulers, grid, own guide lines | missing | P2 | View | |

### Transform
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| Drag one object; 8 resize squares; snap lines; Alt switches snapping off†; position and size shown | works | | | |
| B4 Drag a picture | broken | P0 | Pointer | 1 |
| B3 Drag several | broken | P0 | Pointer | 2 |
| B5 Arrow keys with several, near the edge | broken | P0 | Transform math | 2 |
| T1 Keep proportions | partial | P0 | Transform math | 2 |
| T2 Resize several or a group | missing | P0 | Transform math | 2 |
| Shift+drag moves in a straight line†. Today Shift+drag does nothing | missing | P1 | Pointer | 2 |
| Place an object partly over the slide edge (full-width pictures and bands) | missing | P1 | Transform math | 2 |
| Shift+arrow resizes. Today it is a bigger move (decision A, section 9) | differs | P1 | Commands | 3 |
| Ends of a line move freely. Today only left and right, so the slope of a diagonal cannot be corrected | partial | P1 | Transform math | after P0 |
| Rotate: handle, and Alt+← → for 15°. Also: rotated text in the HTML arrives straight, without a warning | missing | P1 | Object data | after P0 |
| Snap to equal gaps between objects | missing | P1 | Transform math | after P0 |
| X, Y, W, H for several objects | missing | P1 | Commands | after P0 |
| Esc during a drag cancels it. Today the move stays | missing | P2 | Pointer | 2 |
| Ctrl+resize keeps the center | missing | P2 | Transform math | 2 |
| Flip | missing | P2 | Object data | |
| Finger drag. Today the object moves a little (0.1") and stops, and that small move is kept | broken | P2 | Pointer | 2 |

### Groups and layer order
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| G1 Group, ungroup, work inside a group, real group in the file | missing | P0 | Object data + Export | 4 |
| G2 Layer order | missing | P0 | Commands | 3 |
| Cards arrive from the HTML as groups (section 9, C) | not wanted (user, 2026-12-23) | | | |

### Clipboard
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| Paste formatted text while typing: arrives as plain text in the look of the place | works | | | |
| C1 Copy, cut, paste objects | missing | P0 | Clipboard | 3 |
| C2 Ctrl+D, Ctrl+drag | missing | P0 | Commands + Pointer | 3 |
| C3 Pictures from outside. Today a dropped picture is treated as an HTML upload | missing | P0 | Clipboard | 3 |
| Text from outside becomes a new text box | missing | P1 | Clipboard | 3 |
| Paste cells from Excel, as a new table or into cells. **Score 6, but placed in P1**: numbers are at stake (formats, rounding, hidden decimals), so it needs its own design | missing | P1 | Clipboard + Tables | first after P0 |
| Copy cells inside a table | missing | P1 | Clipboard + Tables | first after P0 |
| Copy the look: Ctrl+Shift+C, Ctrl+Shift+V | missing | P1 | Commands | after P0 |
| Paste into PowerPoint as editable objects | not possible: a web page can give the clipboard only text, pictures and web content | | Export stays the way | |

### Text
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| Double-click or Enter opens the text; Esc goes back to the box; Undo while typing; the box grows with the text | works | | | |
| B1 Font size field | broken | P0 | – | 1 |
| X1 Format selected words | missing | P0 | Text | 6 |
| X2 Bullets and levels | missing | P0 | Object data + Text | 7 |
| F2 opens the text. Today only in tables | partial | P1 | Commands | 3 |
| Ctrl+Shift+> and < for size; Ctrl+L, E, R for alignment | missing | P1 | Commands + Text | 6 |
| Line spacing, vertical position, strikethrough | missing | P1 | Text | 6 |
| Font, size and color for several objects | missing | P1 | Commands | 6 |
| Type inside a shape | missing | P1 | Object data | after P0 (user, 2026-12-24) |
| Find and replace in the full deck, tables too (code names, dates) | missing | P1 | Commands | after P0 |
| Links | missing | P2 | Text | |
| A letter key on a selected text box does nothing (decision B, section 9) | differs | | | |

### Insert and look of objects
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| N1 New text box | missing | P0 | Commands | 3 |
| New rectangle, oval, line, arrow | missing | P1 | Commands | after P0 |
| New table, new chart | missing | P1 | Commands | after P0 |
| Shapes: border width, dashes, no fill, see-through. Lines: color and width have no control at all | partial | P1 | Commands | after P0 |
| Replace a picture and keep its place | missing | P1 | Clipboard | after P0 |
| Charts: double-click opens the numbers; add or remove a year or a series | missing | P1 | Commands | after P0 |
| Tables: merge and split cells | missing | P1 | Tables | after P0 |
| Tables: Tab in the last cell adds a row | missing | P2 | Tables | |
| Crop a picture | missing | P2 | Object data | |

### Right-click, undo, slide list
| Interaction | Now | Rank | System | Step |
|---|---|---|---|---|
| Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, buttons | works | | | |
| M1 Right-click menu everywhere | missing | P0 | Commands | 3 |
| B2 Keys after the side panel | broken | P0 | Commands | 1 |
| B6 Undo shows the slide it changed, and selects the object again | broken | P0 | History | 1 |
| U1 One action, one step | partial | P0 | History | 1 |
| U2 Ctrl+S | missing | P0 | Commands | 1 |
| Slide list: delete a slide (today only "Exclude"), new slide, copy and paste, arrow keys | missing | P1 | Commands | after P0 |
| Slide list: drag to change order, select several | missing | P1 | Pointer | after P0 |

## 5. Keys: what a PowerPoint user will press

| Keys | PowerPoint | Shelfware today | Step |
|---|---|---|---|
| Ctrl+A / C / X / V / D | all, copy, cut, paste, duplicate | the browser takes them | 2, 3 |
| Ctrl+G, Ctrl+Shift+G | group, ungroup | the browser takes them | 4 |
| Ctrl+Shift+] and [ | one step forward, back | nothing | 3 |
| Ctrl+B / I / U | bold, italic, underline | tables only | 6 |
| Ctrl+Shift+> and < | bigger, smaller text | nothing | 6 |
| Arrow, Ctrl+arrow | move, move finely† | move 0.05", both the same | 3; smaller steps when zoomed in: 5 (user, 2026-12-23) |
| Shift+arrow | **resize** | move 0.2" | 3 (decision A) |
| Alt+← → | rotate 15° | nothing | after P0 |
| Tab, Shift+Tab | next object | invisible focus | 3 |
| Enter, F2, Esc | into the text, out of the text | Enter and Esc work | 3 |
| Page Up, Page Down | other slide | nothing | 3 |
| Ctrl + and −, Ctrl+Alt+O | zoom, fit | the browser zooms the full page | 5 |
| Ctrl+S | save | browser window "save page" | 1 |
| Ctrl+Z, Ctrl+Y | undo, redo | work, except after the side panel | 1 |
| Ctrl+M | new slide | nothing | after P0 |

On a Mac, Cmd takes the place of Ctrl. Some keys belong to the browser and cannot be taken over (for example Ctrl+N, Ctrl+W, Ctrl+T).

## 6. The shared systems

One fix per gap would give a different behavior in every corner. Almost all gaps depend on nine parts.

| System | What it is | Today | Verdict |
|---|---|---|---|
| **Commands** | One list of all actions: name, keys, when it is allowed, what it does. Keyboard, right-click menu and buttons all read this list, so they cannot disagree | Keys sit in one long function in the main screen (`ConverterApp.tsx:742`) and in a second one for tables (`SlideTable.tsx:460`). There is no menu for objects | **Refactor.** New file; existing actions move into it |
| **Selection** | Which objects, and inside which group | A plain list of object names. Good base | **Supports it.** Add groups and Tab order |
| **Pointer** | One place that turns mouse and finger movement into select, move, resize, copy | Can hold exactly one object (`DragSession`, `SlideRenderer.tsx:55`). This is the cause of B3 | **Refactor.** The largest single change |
| **Transform math** | Pure rules: new place and size, snapping, limits | Good, tested, with one rule no library has: text snaps to its letters, not to its invisible box (`editorUtils.ts`) | **Supports it.** Extend from one box to many |
| **View** | Zoom and position | The slide already draws itself to fit the width it gets (`SlideRenderer.tsx:140`), and the table toolbar follows it. So zoom = give it another width | **Supports it.** Small addition |
| **History** | Undo steps | Can already join changes into one step, but only text and table edits use it. It does not know the slide or the selection | **Small refactor** |
| **Object data** | What a slide remembers | No groups. Rotation has a field that nothing reads or writes (`types.ts:115`). One bullet setting per *box*, not per paragraph (`types.ts:109`). Shapes cannot hold text | **Extend.** Groups and rotation: optional fields, old decks stay valid. Paragraphs: a real change of shape, old decks are converted when read (`storageRepository.ts:147`) |
| **Clipboard** | Copy and paste, inside and from outside | Nothing | **New.** What comes from outside is checked at the door: only plain text, pictures and our own objects get in, never foreign HTML |
| **Text** | Typing with styled words | Works for full boxes. The word-level rules exist and are tested, but only tables use them (`SlideTable.tsx:293`) | **Supports X1.** Bullets need the paragraph data first |

**Export to PowerPoint**, tested with our library today: rotation works, several bullets with levels in one box work. Groups do not: the library cannot write them. We add them to the finished file ourselves, the same way we already correct charts and transitions (`pptxExporter.ts:302`, `:685`). This needs a look in desktop PowerPoint before it counts as done.

## 7. Approaches: our code, or a canvas library?

| | For | Against |
|---|---|---|
| **A. Extend our own editor (recommended)** | Keeps real tables, typing in place, snapping to letters, and the match with PowerPoint. Tests stay valid. No cost, no new dependency | We write the move and resize logic for several objects ourselves. The rules are mostly there |
| B. Add only a handle library ([Moveable](https://github.com/daybrush/moveable), free) | Ready-made handles for groups and rotation | Last release in December 2023. It does not know our snapping, table lines or Undo, so we would replace half of it. It solves one of nine systems |
| C. Replace with a canvas library (Konva, Fabric; free) | Move, resize and rotate built in; fast with thousands of objects | They paint pixels. Tables, typing, bullets and wrapped text must be built again: about 2,700 lines of working screen code. The match with PowerPoint would have to be won again. Our slides have about 20 objects, not thousands |
| D. Replace with a full whiteboard (tldraw) | Best feel out of the box | [Commercial license](https://tldraw.dev/sdk-features/license-key) needed, price only through sales. Own data format: tables and charts have no place in it |

**Why A.** The hard part of this product is not dragging boxes. It is text, tables and charts that look the same in PowerPoint. We have that. A canvas library gives us the easy part and takes away the hard one.

**When to think again:** if step 7 (bullets) shows that our own typing code is too weak, use a text library for that part only (for example ProseMirror, free). Step 7 starts with a short trial to find out.

## 8. Build order

Rule: first stop the harm, then the most frequent work, then what depends on it. Each step has its own branch, tests with a real mouse and keyboard, and your yes before a merge.

| Step | What you can do after it | Closes | Builds | Size |
|---|---|---|---|---|
| **1. Fix what is broken** (built 2026-12-23) | Type a font size, drag a picture, trust Ctrl+Z everywhere, press Ctrl+S | B1, B2, B4, B6, U1, U2 | History; start of Commands | S |
| **2. Several objects at once** (built 2026-12-23) | Drag a box around a card and move, nudge or resize it as one. Logos keep their shape | B3, B5, S1, S2, T1, T2 | Pointer, Transform math | M |
| **3. Copy, paste, order, right-click** (built 2026-12-23) | Copy objects to another slide, paste a logo, add a text box, bring to front, all from a right-click menu | C1, C2, C3, G2, M1, N1, V3 | Commands, Clipboard | M |
| **4. Groups** (built 2026-12-23) | Ctrl+G, and PowerPoint opens a real group | G1 | Object data, Export | M |
| **5. Zoom** (built 2026-12-23) | Ctrl+scroll to a footnote and back | V1, V2 | View | S |
| **6. Words in a text box** (built 2026-12-24) | Make one figure bold or blue | X1 | Text | S |
| **7. Bullets** (built 2026-12-24, without typing in shapes) | Enter for the next bullet, Tab for a level; a list is one box | X2 | Paragraph data: import, editor, export, saved decks | L |

- **Fixed order:** 1 → 2 → 3 → 4. Groups need steps 2 and 3. **Free:** 5 and 6 can move up at any time.
- **Why bullets are last:** they are as frequent as anything here, but they change how text is stored in every saved deck. That is safer on a stable editor.
- **After step 7:** paste from Excel first, then line ends, rotation, slide list, find and replace, new shapes.

### How each step is proved
1. Each closed gap gets a test that uses a real mouse and keyboard and fails on today's app.
2. All existing tests stay green (`npm run check`).
3. Steps 3, 4 and 7: the exported file is opened in desktop PowerPoint and compared with the screen.
4. Decks saved before the step open without a change.

### What would make this a failure
- A number changes by accident: a stray key, a paste, a resize.
- The slide and the PowerPoint file no longer match.
- Your screens get rearranged. Additions only.

## 9. For the user to decide

**What gets added to the screen.** The design is yours, so this is the full list: a right-click menu (step 3); "Add text box" and "Add picture", in that menu and as two buttons above the slide (step 3); order and group buttons in the side panel when objects are selected (steps 3 and 4); a small zoom control, − 100% + Fit, at the bottom right of the grey area (step 5); a text toolbar like the one of the tables (step 6). Nothing moves, nothing is restyled.

**A. Shift+arrow.** PowerPoint: resize. Today here: a bigger move. *Recommendation: follow PowerPoint.* That is the goal, and nobody has years of habit with ours.

**B. A letter key on a selected text box.** *Recommendation: it keeps doing nothing.* You type after a double-click, Enter or F2. This is the rule you approved for table cells: a key pressed by accident must not change a number.

**C. Later, not now: cards arrive as groups.** The converter knows which texts sit inside which box. It could group them, so a KPI card moves as one from the start. *Recommendation: yes, but only after step 4, when you can feel how groups work.* **Decided by the user on 2026-12-23: no. Cards stay loose, and the user groups them.**

## 10. Not in this plan
Slide show, animations, comments, several people in one deck at the same time, slide masters, connectors that stick to shapes, video.
