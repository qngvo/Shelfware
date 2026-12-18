# How we build Shelfware with Superpowers

Superpowers (v7, by Jesse Vincent, MIT license) is installed in Claude Code for your user account. Source: https://github.com/obra/superpowers

## What it is

A set of written work rules ("skills") for Claude. Not an app. Not part of Shelfware. It changes **how** Claude builds, not **what** Shelfware does.

At the start of each session, Superpowers tells Claude: "Before any task, check for a skill that fits, and follow it." The skills are mandatory steps, not tips.

## Why it fits Shelfware (first principles)

| Bedrock fact | What Superpowers forces |
|---|---|
| Costly failure = wrong number or lost edit reaching a buyer | Test first, then code (TDD). Proof before "done". |
| You cannot read code, so you judge by what you can see | A short written design you approve **before** any code. |
| Business rules (versions, access) must be right from day one | Design and data shape agreed first; plan written in small, checkable tasks. |
| Small team, low budget | YAGNI ("you aren't gonna need it"): no extras built "for later". |

It is the same discipline as our `CLAUDE.md`, but enforced step by step.

## The loop: 7 steps, and your job in each

| # | Skill | What Claude does | What you do |
|---|---|---|---|
| 1 | **brainstorming** | Asks questions, one at a time, about what you want and why. Plays it back. Writes a short design doc. | Answer in plain English. Correct it. Approve the design. **This is your main job.** |
| 2 | **writing-plans** | Splits the design into small tasks. Each has exact files and a check. | Skim. Say "go" or push back on scope. |
| 3 | **using-git-worktrees** | Makes a separate copy of the code on a new branch, so `main` stays safe. | Nothing. |
| 4 | **subagent-driven-development** or **executing-plans** | Builds task by task. Subagent mode: a fresh helper per task plus a review after each (thorough, costs more). Inline mode: one session, one review at the end (cheaper). | Nothing. Can run for an hour or more. |
| 5 | **test-driven-development** | Writes a test that fails, then the code that makes it pass. Deletes code written without a test. | Nothing. |
| 6 | **requesting-code-review** | Reviews the whole branch against the plan. Critical problems block progress. | Nothing. |
| 7 | **finishing-a-development-branch** | Runs checks. Sends you the plain-English report from `CLAUDE.md`. Asks before it merges to `main` or pushes. | Look at the result. Judge it. Say yes or no to the merge. |

Other skills fire when needed:

- **systematic-debugging**: a bug. Finds the root cause before any fix.
- **verification-before-completion**: Claude must prove "it works" with real output.
- **dispatching-parallel-agents**: splits independent work across helpers.
- **diagnosing-superpowers**: when a session went wrong, finds out why.

## How to start

1. Open a **new** Claude Code session in `C:\Shelfware`. (Superpowers loads at session start. Sessions opened before the install do not have it.)
2. Describe the feature in plain English. No special words needed. Skills fire on their own.

Example first prompts for milestone 1:

> Let's build the core of milestone 1: a banker uploads a CIM draft (Word or PowerPoint) to a deal, and sees a list of every version with who uploaded it and when.

> Brainstorm how a banker should see "what changed" between two CIM versions. Think about what a banker cares about (numbers, sections, slides), not line-by-line text.

> Brainstorm the data shape for teams, deals, CIMs and versions, and who can see what.

## Phrases you can use

| You say | Effect |
|---|---|
| "Let's build X" / "brainstorm X" | Starts step 1. |
| "Looks good, write the plan" | Step 2. |
| "Go" / "execute with subagents" | Step 4, thorough mode. |
| "Execute inline" | Step 4, cheaper mode. |
| "X is broken: [what you see]" | Systematic debugging. |
| "Review the branch" | Code review now. |
| "Skip brainstorming, just do it" | For small, clear changes (a typo, a color). |
| "Figure out what went wrong with superpowers in this session" | Diagnosis. |

## Where things are saved

Everything about one feature sits in one folder: `docs/features/<feature>/`

- `README.md`: status, decisions, progress, what failed, next step.
- `YYYY-MM-DD-design.md`: the design you approved.
- `YYYY-MM-DD-plan.md`: the build plan. Ticked boxes show progress.

The list of all features and their status: `docs/features/README.md`. All of it is committed to git, so the repository itself tells any new agent what we are building and why.

## Rules of priority

`CLAUDE.md` wins over Superpowers (Superpowers says so itself). So:

- Asking before money, new outside services, access changes, or anything that cannot be undone: unchanged.
- Report format: Claude still ends with the plain-English "What I did / Result / Suggestions" report.
- Merge: Claude always asks before it merges to `main` or pushes to GitHub. One "yes" covers one merge only.
- Separate branch or worktree: Claude makes one without asking (it keeps `main` safe and is easy to undo).

## Costs and limits

- Subagent mode uses many more tokens. Use it for core logic (versioning, access, comparison). Use inline mode for small UI work.
- Brainstorming asks many questions. That is the point: 10 minutes of questions saves hours of wrong code.
- Telemetry: the optional "visual companion" in brainstorming loads a logo from the authors' website, which tells them the Superpowers version. No project data. To turn off, set the environment variable `SUPERPOWERS_DISABLE_TELEMETRY=1`.
- Update: `claude plugin update superpowers@claude-plugins-official`
- Remove: `claude plugin uninstall superpowers@claude-plugins-official`
