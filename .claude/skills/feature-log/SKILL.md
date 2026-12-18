---
name: feature-log
description: Use when work on a Shelfware feature starts, changes status, ends a work stretch, or the user decides how a feature should behave. Creates or updates the feature record in docs/features/ so the repository itself tells the next agent what is built, why, and what comes next. Replaces session notes and handoffs in this project.
---

# Feature log

The repository is the project's memory. A new agent must understand any feature from `docs/features/` and the code alone. No session notes, no handoffs.

## When

- A design starts → create the folder and record (status Designing).
- Design approved, plan written, build starts, build checked, merged, dropped → update status.
- The user decides how a feature behaves → add to Decisions.
- End of any work stretch on a feature → add one Progress line and set Next step.

Update the record **in the same branch and commit as the work**, so code and record never disagree.

## Where

- Index: `docs/features/README.md` — one row per feature. Update the Status and Record columns.
- Record: `docs/features/<slug>/README.md`. Slug: 2–4 words, kebab-case, named for what the banker gets (`compare-versions`, not `diff-engine`).
- Superpowers files go in the same folder: `YYYY-MM-DD-design.md`, `YYYY-MM-DD-plan.md`. Not in `docs/superpowers/`.

## Record format

Leave out empty sections. Plain English (ASD-STE100), short. Facts only: no chat recap, no step-by-step log.

```markdown
# <Feature name>

**Status:** <Idea | Designing | Planned | Building | Waiting for merge | Done | Dropped> · **Updated:** YYYY-MM-DD · **Branch:** `<branch>` or merged

## What and why
<What a banker can do when this is done, and why it matters. 2–4 lines.>

## Scope
- In: <...>
- Out for now: <...>

## Decisions
- YYYY-MM-DD — <decision> — <why>. <"User" if the user decided; "Engineering" if Claude decided>.

## Progress
- YYYY-MM-DD — <what a user can now do, or what part now works> — proof: <tests, `npm run check`, manual check>.

## What failed
- <What was tried> — <why it was dropped>. (So nobody tries it again without a new reason.)

## Open questions
- <Question> — <who or what answers it>.

## Next step
<One concrete step a new agent can start on.>

## Where it lives
- Design: `<file>` · Plan: `<file>`
- Code: `shelfware/<paths>`
- Tests: `<paths>`
- Patterns set here: `.claude/rules/<file>.md`
```

## Rules

- Record only facts that are true now. Never mark something done without proof. Mark unproven items "unproven".
- Never rewrite old Decisions or Progress lines. Add new dated lines. A reversed decision gets a new line that says so.
- A decision that affects more than this feature (a new tool, a data rule for all features, a work method) also goes in `docs/decisions.md` with the `record-decision` skill.
- A pattern this feature sets that later code must follow (for example "every server action checks deal access first") becomes a path-scoped rule in `.claude/rules/`, so it loads when an agent touches matching code. Link it under "Patterns set here".
- No secrets, no client data, no real CIM content. Describe test files, do not paste them.
- Commit on the working branch. Never merge or push without the user's yes.
