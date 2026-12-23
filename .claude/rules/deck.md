---
paths:
  - "shelfware/lib/converter/**"
  - "shelfware/components/converter/**"
  - "shelfware/app/globals.css"
---

# Converter rules

- **The look is the user's own.** The screens are the user's SlidePress design, carried over exactly. Do not redesign, restyle, move, rename or remove anything on screen unless the user asks for that change.
- **One set of slides.** Everything works on `SlideData` in `shelfware/lib/converter/types.ts`. Import creates it (AI may later), the editor changes it, export reads it.
- **Never invent a number.** A chart value comes from a number printed in the source, or from the user. Do not measure, interpolate or round. If one is missing, leave the chart blank with a warning.
- **Never lose something in silence.** If a part of the source cannot be carried over, add a warning to the conversion notes.
- **Never lose an edit.** Converting again replaces all edits. Do it only when the file or a conversion option changed, and keep Undo working.
- **A new key is a line in `shortcuts.ts`.** Do not listen for keys anywhere else; only the cells of a table have their own keys, in `SlideTable.tsx`. Text that is being typed keeps its keys.
- **All dragging goes through `trackPointer.ts`**, and on objects through `useSlidePointer.ts`. The rules for places and sizes are plain functions in `transform.ts`: many boxes in, many boxes out. Never write one for a single object.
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
