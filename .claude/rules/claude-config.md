---
paths:
  - ".claude/**"
  - "CLAUDE.md"
---

# Editing Claude's own setup

Pick the right place for a new instruction:

| Need | Place | Enforced? |
|---|---|---|
| Must never happen (or must always ask) | `.claude/settings.json` permissions or hooks | Yes |
| Short rule for one kind of file | `.claude/rules/<topic>.md` with `paths:` | No, guidance |
| Rule for every session | `CLAUDE.md` (keep it short) | No, guidance |
| Repeatable procedure with steps | `.claude/skills/<name>/SKILL.md` | No, guidance |

- Prefer enforcement over text. If a rule can be a permission, hook, test, type or lint rule, make it that.
- No `README.md` or other notes inside `.claude/rules/`: every `.md` file there loads as a rule.
- One topic per rule file. Rules without `paths:` load every session, so add `paths:` unless the rule truly applies everywhere.
- Skills need `name` and a `description` that says when to use them. Write the description as the trigger: "Use when ...".
- Write all rules and skills in plain English (ASD-STE100), short sentences.
- Do not copy text from `CLAUDE.md` into a rule. One fact, one place.
- After a change, prove it loads: start a fresh session (or `claude -p`) and check that the rule, skill or permission takes effect.
- Update `.claude/README.md` when you add or remove a rule, skill or setting.
