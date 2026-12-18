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
| AI deck builder | Idea | Give Shelfware the company materials. Get a deck that tells one story: each slide makes one point, slides flow, and charts, logos, icons and tables carry the message instead of paragraphs. Opens and edits in PowerPoint. | — |
| Logins, teams and deal access | Idea | Each user logs in and sees only the deals their team gives them. | — |

Source: "What Shelfware is" in `../../CLAUDE.md`. The deck builder splits into smaller features during its design. Order and scope are not fixed until each design is approved.

## Dropped

| Idea | Dropped on | Why |
|---|---|---|
| CIM version control: upload versions, version history, compare versions, roll back | 2026-12-18 | No pain to solve. SharePoint, Teams and OneDrive already keep every version, with who and when. User decision. See decision 6 in `../decisions.md`. |

## Blocked on

- Supabase and Vercel accounts (user). Steps: `../setup.md`. Designs can start now. Building needs the accounts.

## How a feature record works

Each feature gets a folder `docs/features/<slug>/` when its design starts:

- `README.md` — the living record: status, scope, decisions, progress, what failed, next step, where the code lives.
- `YYYY-MM-DD-design.md` — the design the user approved (Superpowers brainstorming).
- `YYYY-MM-DD-plan.md` — the build plan; ticked boxes show task progress (Superpowers writing-plans).

Claude keeps the record current with the `feature-log` skill (`.claude/skills/feature-log/`), in the same branch as the code.
