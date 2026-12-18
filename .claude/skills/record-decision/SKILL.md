---
name: record-decision
description: Use when the user approves a choice about how Shelfware is built (a new tool, outside service, plugin, architecture, data rule or work method), or asks to record, change or reverse a decision. Adds the entry to docs/decisions.md in the house format.
---

# Record a decision

`docs/decisions.md` is the record of every approved choice. `CLAUDE.md` requires it.

## Rules

- Record only what the user approved. A proposal is not a decision. If approval is not clear, ask first.
- Never rewrite or delete an old entry. If a new decision replaces one, add a new entry, and add one line to the old entry: `- **Superseded by:** decision N.`
- Newest entry at the bottom. Number = last number + 1.
- Plain English (ASD-STE100), short sentences, no jargon (or define it once).

## Format

```markdown
## N. <Topic>: <the choice in a few words>

- **Date:** YYYY-MM-DD
- **Decision:** What we chose. Concrete: names, versions, where it lives.
- **Why:** The facts that make this the right choice for Shelfware. Tie them to the bedrock truths in CLAUDE.md where they apply.
- **Considered and rejected:** Other options and why not. Leave out if none.
- **Tradeoffs and risks:** What it costs us (money, lock-in, effort, risk) and any fix.
- **Revisit when:** The event that should make us look again. Leave out if none.
```

## Steps

1. Read `docs/decisions.md` to get the next number and check for a decision this one replaces.
2. Write the entry.
3. If it changes how we work, check `CLAUDE.md` still agrees with it. Propose an edit if not.
4. Commit on the working branch. Do not merge or push without the user's yes.
