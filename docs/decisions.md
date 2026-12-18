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

## 4. Claude setup: Superpowers plugin + a shared `.claude` folder

- **Date:** 2026-12-18
- **Decision:**
  - Install the **Superpowers** plugin (v7, Jesse Vincent / Prime Radiant, MIT license) from Anthropic's official plugin marketplace, for the user's account. It makes Claude follow a fixed loop: design you approve → written plan → test-first build → review → report. Guide: `docs/how-we-build-with-superpowers.md`.
  - Keep project rules and skills in `.claude/`, committed to git. Rules that matter most are enforced in `.claude/settings.json`: Claude must ask before every push or merge, and cannot read the real secrets files. Map: `.claude/README.md`.
- **Why:**
  - The costly failure is a wrong number or a lost edit reaching a buyer. Superpowers forces design-before-code, tests-first and proof-before-"done".
  - You judge by what you can read. Superpowers puts a short written design in front of you before any code.
  - Text rules can be ignored; enforced settings cannot. "Always ask before merge or push" is too important to leave as text only.
  - In git, the setup is the same in every session and for any future engineer.
- **Considered and rejected:** pstack (see decision 3): built for a much larger team and codebase.
- **Tradeoffs and risks:**
  - Superpowers' "subagent" build mode uses many more tokens. Use it for core logic only.
  - Superpowers asks many design questions. More time up front, less rework.
  - The push/merge rule means a second "Allow" click in the app after your "yes" in chat.
  - Superpowers' optional visual companion loads a logo from its authors' website (version number only, no project data). Off switch: `SUPERPOWERS_DISABLE_TELEMETRY=1`.
- **Revisit when:** Superpowers slows small changes more than it helps, or a second engineer joins.

## 5. Project memory: the repository, one record per feature

- **Date:** 2026-12-18
- **Decision:**
  - The repository is the project's memory. Any agent gets context by reading it, not from session notes or handoffs.
  - Each feature has a folder `docs/features/<slug>/` with a living record (`README.md`: status, scope, decisions, progress, what failed, next step, where the code lives), plus its Superpowers design and plan.
  - `docs/features/README.md` lists every feature and its status. Agents read it before any work.
  - The `feature-log` skill keeps records current, in the same branch and commit as the code.
  - Patterns that later code must follow become path-scoped rules in `.claude/rules/`.
  - The personal `session-close`, `session-handoff` and `session-resume` skills are not used in this project. They stay for research work elsewhere.
- **Why:**
  - Session notes describe a conversation. A new agent needs the state of the product: what exists, why, and what comes next. That belongs next to the code, under version control, where it cannot drift from it.
  - One folder per feature means one place to read. The design, the plan and the progress of a feature stay together.
  - Rules that load when matching code is touched guide agents at the exact moment they need them.
- **Considered and rejected:**
  - Session notes in `SESSIONS/`: record conversations, not the product; a second log beside the code.
  - Superpowers' default folders (`docs/superpowers/specs`, `plans`): splits one feature across two folders, with no record of status or decisions.
- **Tradeoffs and risks:**
  - A record is only useful if it is current. Fix: update it in the same commit as the code.
  - The Remember plugin keeps its own personal session diary (`.remember/`, not in git). Kept by user choice; the feature records are the source of truth when they disagree.
