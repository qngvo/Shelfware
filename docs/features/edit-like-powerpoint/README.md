# Edit like PowerPoint

**Status:** Waiting for merge (step 1 of 7) · **Updated:** 2026-12-23 · **Branch:** `feature/powerpoint-editing-parity`

## What and why
A PowerPoint user edits a slide in Shelfware by muscle memory: select several objects, move, group, copy, paste, zoom, right-click, with the same keys and mouse habits. Today the editor handles one object at a time.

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

## Progress
- 2026-12-23 — Gap analysis written — proof: each interaction tried in the running app with real mouse and keyboard events (Chrome), for every object type. 24 gaps are P0; 6 of them are faults in tools that exist.
- 2026-12-23 — Step 1 built: gaps B1, B2, B4, B6, U1, U2 closed — proof: 30 tests of the full app (`tests/browser/app.test.ts`), 26 of them seen failing on the old behavior first, 4 guard what already worked; 11 tests for the rules; `npm run check` in parts, all 242 pass; the six gaps tried again in the running app.
- Unproven: Safari, Firefox, Mac, real client decks.

## Known and open
- A font list that is opened with the mouse and closed without a choice keeps the arrow keys until the next click.

## Open questions
- Cards arrive from the HTML as groups (spec, section 9, C)? After step 4. — user.

## Next step
The user says yes or no to the merge of step 1. Then step 2: several objects at once (spec, section 8).

## Where it lives
- Spec: `INTERACTION_SPEC.md` · Plan of step 1: `2026-12-23-step-1-plan.md`
- Code: `shelfware/lib/converter/shortcuts.ts` (all keys, except those of table cells), `editorUtils.ts` (`placeOfChange`, `createStepNamer`, `changeElements`), `shelfware/components/converter/NumberField.tsx`, `ConverterApp.tsx`
- Tests: `shelfware/lib/converter/shortcuts.test.ts`, `editorUtils.test.ts`, `shelfware/tests/browser/app.test.ts` (runs the full app)
- Patterns set here: `.claude/rules/deck.md`
