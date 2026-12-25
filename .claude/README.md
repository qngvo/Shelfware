# The `.claude` folder: how Claude works on Shelfware

This folder holds the rules and tools Claude uses on this project. It is in git, so every session (and any future engineer) uses the same setup. Official guide: https://code.claude.com/docs/en/claude-directory

## Two kinds of rules

| Kind | What it means | Where |
|---|---|---|
| **Enforced** | Claude Code blocks the action or asks you, whatever Claude "decides". | `settings.json` |
| **Guidance** | Instructions Claude reads and follows. Not enforced by the software. | `CLAUDE.md`, `rules/`, `skills/` |

When a rule matters a lot, we make it enforced.

## What is here now

| File | What it does |
|---|---|
| `settings.json` | **Enforced.** (1) Claude must ask you before every `git push` and `git merge`. (2) Claude cannot read `.env` / `.env.local` (the files with real passwords and keys). (3) Claude may run the quality check and read-only git commands without asking. |
| `rules/secrets.md` | Guidance that loads when Claude touches a settings file (`.env*`): no secrets in code, chat or git. |
| `rules/components.md` | Guidance that loads when Claude touches a screen part: which folder it belongs in. |
| `rules/deck.md` | Guidance that loads when Claude touches the converter or the Decks, Templates and Guide pages: keep the user's SlidePress look, never invent a number, never lose content or an edit, and the user's six table rules. |
| `rules/claude-config.md` | Guidance that loads when Claude edits this folder: where each new rule or skill belongs. |
| `skills/record-decision/` | A procedure: when you approve a choice, Claude adds it to `docs/decisions.md` in our format. You can also type `/record-decision`. |
| `skills/feature-log/` | A procedure: keeps each feature's record in `docs/features/` current (status, decisions, progress, next step). This is how the repository stays the project's memory. |
| `README.md` | This map. Claude does not load it as a rule. |

Outside this folder:

| File | What it does |
|---|---|
| `CLAUDE.md` (root) | The project brief. Loads in every session. |
| `.worktreeinclude` (root) | Copies `shelfware/.env.local` into each separate working copy, so the app runs there too. |
| `.gitignore` (root) | Keeps personal files (`.claude/settings.local.json`, `CLAUDE.local.md`) out of git. |

## Folders we can add later

Add them only when there is a real need (no empty folders "for later").

| Folder | Use |
|---|---|
| `agents/` | A specialist helper with its own instructions, for example a "CIM numbers checker". |
| `commands/` | Old form of skills. Use `skills/` instead. |
| `output-styles/` | A different way for Claude to answer, for example a "teach me" mode. |
| `workflows/` | Scripts that run many helpers at once. |
| `settings.local.json` | Your personal settings for this project. Not shared. |

## How to add a rule or skill

Say it in plain English. Claude picks the right place.

- "Make it a rule: never delete a CIM version." → probably enforced in the database, plus a rule.
- "Make a skill for preparing a CIM comparison report." → `skills/<name>/SKILL.md`.
- "Whenever you touch upload code, check the file type first." → `rules/uploads.md` with `paths:`.

New rules and skills take effect in the next session.
