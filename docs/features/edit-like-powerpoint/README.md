# Edit like PowerPoint

**Status:** Designing · **Updated:** 2026-12-23 · **Branch:** `feature/powerpoint-editing-parity`

## What and why
A PowerPoint user edits a slide in Shelfware by muscle memory: select several objects, move, group, copy, paste, zoom, right-click, with the same keys and mouse habits. Today the editor handles one object at a time, and some existing tools do the wrong thing.

## Scope
- In: selection, view, move and resize, groups and layer order, clipboard, text editing, right-click menus, undo.
- Out for now: slide show, animations, comments, working together live, slide masters, connectors, video. Paste from Excel comes first after the P0 list, with its own design.

## Decisions
- 2026-12-23 — Gap analysis first, no code before approval — User.
- 2026-12-23 — Proposed, not approved: extend our own editor, no canvas library. Reasons in the spec, section 7. Engineering.

## Progress
- 2026-12-23 — Gap analysis written — proof: each interaction tried in the running app with real mouse and keyboard events (Chrome), for every object type. 24 gaps are P0; 6 of them are faults in tools that exist.

## Open questions
- Is the P0 list right, and the build order? — user.
- Shift+arrow: resize as in PowerPoint, or keep the bigger move? — user (recommendation: PowerPoint).
- What gets added to the screen (spec, section 9)? — user.

## Next step
The user approves the P0 list and the build order. Then: write the plan for step 1 (fix what is broken).

## Where it lives
- Spec: `INTERACTION_SPEC.md`
- Code it will touch: `shelfware/components/converter/ConverterApp.tsx`, `SlideRenderer.tsx`, `ElementInspector.tsx`, `shelfware/lib/converter/editorUtils.ts`, `types.ts`, `pptxExporter.ts`
