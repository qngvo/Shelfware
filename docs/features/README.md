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
| Dropped | Stopped on purpose. The folder says why. |

## Features

| Feature | Status | What a banker gets | Record |
|---|---|---|---|
| Upload CIM versions | Idea | Upload a Word or PowerPoint CIM draft to a deal. Each upload becomes a new version, with who and when. | — |
| Version history | Idea | See every version of a CIM, who uploaded it and when. | — |
| Compare versions | Idea | See what changed between two versions, in banker terms (numbers, sections, slides), and who changed it. | — |
| Roll back | Idea | Make an earlier version the current one, without losing any version. | — |
| Logins, teams and deal access | Idea | Each user logs in and sees only the deals their team gives them. | — |

Source: milestone 1 in `../../CLAUDE.md`. Order and scope are not fixed until each feature's design is approved.

## Blocked on

- Supabase and Vercel accounts (user, step 0). Designs can start now. Building needs the accounts.

## How a feature record works

Each feature gets a folder `docs/features/<slug>/` when its design starts:

- `README.md` — the living record: status, scope, decisions, progress, what failed, next step, where the code lives.
- `YYYY-MM-DD-design.md` — the design the user approved (Superpowers brainstorming).
- `YYYY-MM-DD-plan.md` — the build plan; ticked boxes show task progress (Superpowers writing-plans).

Claude keeps the record current with the `feature-log` skill (`.claude/skills/feature-log/`), in the same branch as the code.
