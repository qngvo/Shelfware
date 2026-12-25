# Features: what we are building and how far it has got

**Read this first.** This file and the feature folders are the project's memory. Any agent or engineer starts here, then reads the folder of the feature they work on. Cross-cutting choices (stack, tools, method) are in `../decisions.md`.

## Status values

| Status | Meaning |
|---|---|
| Idea | Named in the brief or by the user. No design yet. No folder yet. |
| Designing | Design being agreed with the user. |
| Planned | Design approved. Build plan written. |
| Building | Code in progress on a branch. |
| Waiting for merge | Built and checked. Waiting for the user's "yes" to merge. |
| Done | Merged to `main`. |
| Dropped | Stopped on purpose. The folder, or the Dropped table below, says why. |

## Features

| Feature | Status | What a banker gets | Record |
|---|---|---|---|
| HTML to PowerPoint, with an editor | Done | Open an HTML deck, correct it in the browser, and download a PowerPoint file with real text, tables and charts. Every number that could not be carried over is listed. | [html-to-powerpoint](html-to-powerpoint/README.md) |
| Edit tables on the slide | Done | Change column width, row height, shading, borders, text look, rows and columns directly on the slide. PowerPoint shows the same table. | [edit-tables-on-slide](edit-tables-on-slide/README.md) |
| Edit like PowerPoint | Done (all 7 steps are merged) | Edit a slide by PowerPoint muscle memory: several objects at once, groups, copy and paste, zoom, right-click, bullets. | [edit-like-powerpoint](edit-like-powerpoint/README.md) |
| Paste from Excel | Waiting for merge | Copy cells in Excel and paste them on a slide, as a new table or into a table that is there. No number changes without the user seeing it. | [paste-from-excel](paste-from-excel/README.md) |
| AI deck builder | Idea | Give Shelfware the company materials. Get a deck that tells one story: each slide makes one point, slides flow, and charts, logos, icons and tables carry the message instead of paragraphs. Opens and edits in PowerPoint. | — |
| Logins, teams and deal access | Idea | Each user logs in and sees only the deals their team gives them. | — |

Source: "What Shelfware is" in `../../CLAUDE.md`. The deck builder splits into smaller features during its design. Order and scope are not fixed until each design is approved.

## Dropped

| Idea | Dropped on | Why |
|---|---|---|
| CIM version control: upload versions, version history, compare versions, roll back | 2026-12-18 | No pain to solve. SharePoint, Teams and OneDrive already keep every version, with who and when. User decision. See decision 6 in `../decisions.md`. |

## Setup

Done on 2026-12-19. Supabase project `shelfware-dev` (Oregon) and Vercel project, live at https://shelfwareai.vercel.app. Vercel was imported through its GitHub connection, so pushes to `main` deploy there. Steps and checks: `../setup.md` (`npm run check:setup`).

## Next step

Design logins, teams and deal access, so decks can be saved on the server. After that: design the AI deck builder (first decision there: the AI provider, decision 6). The builder creates the same slides that this feature edits and exports.

## How a feature record works

Each feature gets a folder `docs/features/<slug>/` when its design starts:

- `README.md` — the living record: status, scope, decisions, progress, what failed, next step, where the code lives.
- `YYYY-MM-DD-design.md` — the design the user approved (Superpowers brainstorming).
- `YYYY-MM-DD-plan.md` — the build plan; ticked boxes show task progress (Superpowers writing-plans).

Claude keeps the record current with the `feature-log` skill (`.claude/skills/feature-log/`), in the same branch as the code.
