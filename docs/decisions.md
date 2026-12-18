# Decisions

Each approved choice about how Shelfware is built: what we chose, why, and what it costs us. Newest at the bottom.

---

## 1. Repository layout: one repository, app in a subfolder

- **Date:** 2026-12-17
- **Decision:** The git repository starts at the root folder (`Shelfware/`). The web app lives in `shelfware/`. A small `package.json` at the root forwards `npm run dev`, `build`, `start`, `lint` and `setup` to the app.
- **Why:** Shelfware will likely grow past one app (for example, a background worker that reads Word and PowerPoint files and compares versions). The root is the one place that holds all parts, so work, git and notes stay in one place.
- **Tradeoff:** To add a package to the app, run `npm install` inside `shelfware/`, not at the root.

## 2. Backend: Supabase (database, login, file storage) + Vercel (hosting)

- **Date:** 2026-12-18
- **Decision:**
  - **Supabase** for the database (Postgres), user login, and file storage for CIM files.
  - **Vercel** for hosting the web app, deployed from the GitHub repository.
  - AI provider: not chosen yet. Decide at the AI milestone.
- **Why:**
  - Shelfware's data is a chain of linked records: users → teams → deals → CIMs → versions. Postgres is built for linked records. Firebase's main database (Firestore) is not.
  - "Users see only their deals" must be enforced next to the data. Postgres row-level security does this with rules in plain SQL that we can test.
  - Postgres runs on every major cloud, so we can move later if a client asks where data lives. Firestore runs only on Google.
  - Vercel is made by the team that makes Next.js, and deploys each push to GitHub automatically.
- **Considered and rejected:** Firebase. Faster for simple apps, but weak for linked records and harder to move away from.
- **Tradeoffs and risks:**
  - Supabase free projects pause after about a week without use. Fix: regular use, or the paid plan when real users start.
  - Both are hosted services: client data sits on their servers. Acceptable for the first version; review before enterprise clients.

## 3. Engineering method: adapt pstack's principles, do not install the plugin

- **Date:** 2026-12-18
- **Decision:** Take the engineering principles from pstack (Lauren Tan / poteto, MIT license) that fit Shelfware, rewrite them in plain English in `CLAUDE.md`, and back them with an automatic quality gate (`npm run check`). Do not install the full pstack plugin.
- **Why:**
  - pstack is built for a senior engineer running many AI agents in parallel on a large codebase at Cursor: 60 skills, 22 workflows, multi-model review panels, overnight pull-request landing, and Cursor-only features. Shelfware is one small app with one product owner who does not read code.
  - Its principles are the valuable part, and they are short. Putting them in `CLAUDE.md` means they apply on every change, with no commands to learn.
  - Installing it would add 60 skill descriptions to every session and route work to the most expensive models at maximum effort by default: more cost and noise for little gain here.
- **Kept:** 15 of its 24 principles (data shape first, smallest change, guard the edges, prove it works, test behavior, and others). Its "never block on the human" rule became our "just do it / stop and ask" list.
- **Dropped:** the parallel-agent workflows, model panels, formal verification, Cursor automations, and principles about large-codebase migrations.
- **Revisit when:** a second engineer joins, or the codebase grows large enough that parallel agents and automated review panels pay for themselves.
