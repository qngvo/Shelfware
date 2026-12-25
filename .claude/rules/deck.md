---
paths:
  - "shelfware/lib/converter/**"
  - "shelfware/components/converter/**"
  - "shelfware/components/decks/**"
  - "shelfware/components/templates/**"
  - "shelfware/components/guide/**"
  - "shelfware/app/globals.css"
---

# Converter rules

- **The look is the user's own.** The screens are the user's SlidePress design, carried over exactly. Do not redesign, restyle, move, rename or remove anything on screen unless the user asks for that change.
- **One set of slides.** Everything works on `SlideData` in `shelfware/lib/converter/types.ts`. Import creates it (AI may later), the editor changes it, export reads it.
- **Never invent a number.** A chart value comes from a number printed in the source, or from the user. Do not measure, interpolate or round. If one is missing, leave the chart blank with a warning.
- **Never lose something in silence.** If a part of the source cannot be carried over, add a warning to the conversion notes.
- **Never lose an edit.** Converting again replaces all edits. Do it only when the file or a conversion option changed, and keep Undo working.
- **A new command is a line in `COMMANDS` in `shortcuts.ts`**, with its name and keys, and a case in `run` in `ConverterApp.tsx`. The keyboard, the right-click menu and the buttons read that list. Do not listen for keys anywhere else; only the cells of a table have their own keys, in `SlideTable.tsx`. Text that is being typed keeps its keys.
- **One right-click menu.** Every place uses `RightClickMenu.tsx`. A right-click first selects what is under the mouse.
- **Layer order is `drawOrder`** in `slideObjects.ts`: the slide, the layers panel and the file must never sort in their own way. New objects go through `addOnTop` and get a new id.
- **Groups live in `groups.ts`.** An object names its groups in `groups`. Code that turns an object into another kind keeps them with `placeOf`, copies go through `copyOf`, and what a click selects comes from `selectByClick`.
- **The clipboard has one door:** `clipboard.ts`. Only plain text, pictures, cells and our own ticket come in. HTML of copied cells is read only in `readCells.ts`, only for its closed list of facts, and never put on the page. The words of a cell come from the plain text; if the HTML has other words, nothing is pasted. All text from outside goes through `cleanText`: some signs make the PowerPoint file invalid.
- **All copy, cut and paste events are handled in `useObjectClipboard.ts`.** A table does not listen for them: it offers its selected cells through `CellsHandle`. Words from cells go into a table with `putCells`, out of it with `cutOut` and `blockOf`.
- **Never paste a number that can be misread without a word.** `readCells.ts` marks it with a `risk`, `pasteNote.ts` has the sentence for it. A new trap of Excel gets both, and a test with what Excel really gave.
- **All dragging goes through `trackPointer.ts`**, on objects through `useSlidePointer.ts`, and on bullets through `useBulletDrag.ts`. What is dragged on the slide passes the slide as `surface`: then it stays under the mouse when the slide scrolls, and scrolls at the edge. The rules for places and sizes are plain functions in `transform.ts`: many boxes in, many boxes out. Never write one for a single object.
- **Zoom lives in `SlideStage.tsx`, its rules in `zoom.ts`.** Zoom is only another width for the slide. It never changes slide data, Undo or export. A distance that the user judges by eye, such as snapping or the step of a key, counts on the screen.
- **Tools are drawn over the slide, not in it.** Frames, squares, guides and labels go into the layer with `toolsRef` in `SlideRenderer.tsx`, in pixels of the screen. In the slide they would grow with the zoom.
- **What changes must be in view.** A command that changes or selects objects without the mouse calls `showSelection()` in `ConverterApp.tsx`.
- **A change of how text looks is a `TextEdit`** in `textLook.ts`, done by `applyTextEdit`: a text box, some words in it, or a table goes in, and the same comes out. Keys, toolbar and side panel all make one. Only `useSlideText.ts` knows which words are selected. A change names the object it is for: it can arrive when something else is selected.
- **Paragraphs live in `paragraphs.ts`.** The text of a box is one row of runs. A line break in it carries the look of the paragraph after it, or `'same'` for a new line in the same paragraph. Read them with `paragraphsOf`; change them with the functions there. Never build a text with breaks by hand, or bullets get lost.
- **Enter, Backspace at an edge, paste of lines and all else that changes paragraphs is done on the data**, in `beforeInput` of `useSlideText.ts`, and the text is drawn again. The browser types only letters inside one paragraph. Undo while typing is ours too.
- **The library cannot write all of a paragraph.** Its look goes into the finished file in `pptxParagraphs.ts`.
- **A tool for text that is being typed** lies in an element with `data-keeps-typing`. A key that a field uses must not go on to the text.
- **One action is one Undo step.** Something that fires many times (a held key, a color window, typing in a field) names its step with `stepFor`. An action that changes nothing gives the same slides back.
- **A number field is a `NumberField`** with the object in its `key`. A number never counts before the user is done typing it.
- **Changed the shape of `SlideData`?** Saved decks have the old shape. Convert them in `sanitizeWork` in `storageRepository.ts`: every saved deck and draft passes there when it is read.
- **A change to a table** is a function in `editTable.ts`: table in, table out. It counts in grid places, so merged cells stay correct. The components only call it.
- **Changed import or export?** Open the exported file in PowerPoint and look. A file that passes the tests can still look wrong.

# Table rules (from the user)

The table files are `tableExtractor.ts`, `tableCellText.ts` and `divTable.ts`.

- Keep cell text as styled runs, never one plain string.
- Do not add borders or minimum row heights that the HTML does not have.
- Count rowspan and colspan when matching cells to columns.
- If unsure whether a div layout is a table, leave it as separate boxes.
- Do not rewrite the table files unless the user asks.
- Run `npm test` (in `shelfware/`) after every change to export code.
