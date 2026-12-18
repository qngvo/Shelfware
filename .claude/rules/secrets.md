---
paths:
  - "**/.env*"
---

# Secrets and settings files

- `.env.example` holds setting **names** and a comment on where to find each value. Never a real value.
- `.env.local` holds the real values. It is never committed, and Claude is blocked from reading it (`.claude/settings.json`).
- To add a new setting: add the name and a comment to `.env.example`, then tell the user which value to paste into `.env.local` and where to find it.
- Never put a secret in code, chat, commit messages, docs or test files. Code reads settings from environment variables only.
- A key that starts with `NEXT_PUBLIC_` is sent to the browser. Only safe-to-share keys get that prefix. Any secret key (for example a Supabase service-role key) must never have it.
