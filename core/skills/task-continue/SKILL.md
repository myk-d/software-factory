---
name: task-continue
description: Resume a work item that another session or agent (Claude Code, Codex, Gemini, Cursor, Copilot …) started with /task, from its progress note — without re-reading the tracker or redoing finished steps. Use when the user says "continue with task 12345", "resume task 12345", "pick up 12345", or "where did we stop on 12345".
argument-hint: <work-item-id>
---

Continue work item: **$ARGUMENTS**

**Language:** replies in {{language.replies}}; the note, commit messages and code comments in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

Goal: pick up exactly where the last session stopped, spending as few tokens as possible — **the note is the context**. Don't re-read the tracker, the brief, designs or whole skills unless the note lacks something the next step needs.

## Find the note

`<main-checkout>/{{paths.notes}}/<id>.md` (main checkout = parent of `git rev-parse --path-format=absolute --git-common-dir`). Some notes carry a suffix (`<id>-<slug>.md`); ignore `*.review*.md`, `*.brief.md`, `*.check.md`, `*.questions.md`, `*.qa.md`, `*.item.txt`, `*.story.md`. Several matches → ask which. None → tell me and suggest `/task <id>`.

## Resume

{{#dashboard.autoOpen}}First run once `node {{swfBin}} dashboard --ensure --open --port {{dashboard.port}}` (returns immediately; ignore its output and any failure).

{{/dashboard.autoOpen}}1. **Read the note only**: header, Context, Plan, Rejected, Next, the last ~10 Log lines; the rest only if needed. Never retry an approach listed under Rejected without new evidence. `ANSWER …` lines under Next → compare them with the `ASSUMED:` lines in Decisions & assumptions and with the Plan; an answer that contradicts what was done → tell me what changes in the approach (re-plan, rework) before continuing. A `NIGHT RUN CUT OFF` line under Next → the night run stopped mid-step: first `git status` in the worktree, keep what's useful, then continue from that step. `[night]` Log lines name the session (`claude --resume <id>` reopens it) and its log in `<notes>/night/logs/`. `Run: multi` notes keep Context in `<id>.brief.md` — read it only when the next step needs the AC or designs.
2. **Lock** ([protocol.md](protocol.md)): held by another tool and updated < 30 min ago → ask me before taking over.
3. **Check the real state** — the limit may have hit between checkpoints, or someone kept working by hand. First `node {{swfBin}} reconcile <id>`: every `→` line is a mismatch to settle before you continue (pull commits pushed elsewhere, read the diff of uncommitted work, look for an existing PR before creating one, re-run a stale check). Then, only where it says so:
   - `git -C <worktree> status --short`
   - `git -C <worktree> log --oneline <base>..HEAD`
   - `git -C <worktree> diff --stat <base>`
   - No worktree yet, or one created by hand or by another tool → `node {{swfBin}} worktree <id>` (reuses what exists, copies the local config files ({{copyIgnored}}) without overwriting, fills Branch / Worktree / Base in the note).
   Files changed but not in the note → read only their diffs. Don't read unchanged files "for context".
4. **Tell me in ≤ 8 lines:** step, what's done, what's next, any mismatch between note and git. `Next` starts with `WAITING:` → ask me that question again and wait.
5. Set `Lock`, `Agent`, and log `resumed by <tool>`.{{#tracker.sync}} Tracker sync "resume" (assignee = you).{{/tracker.sync}} Note in `review` (PR open): run `node {{swfBin}} notes sync` — it closes the note if the PR is already merged; then, or if I say it's merged:{{#tracker.sync}} tracker sync "merged" ([tracker.md](tracker.md)),{{/tracker.sync}} `node {{swfBin}} note <id> --status done`, and stop. Still open → we are here for review comments: suggest `/pr-comments`.
6. **Continue** from the current `Step` following the `/task` skill (`../task/SKILL.md`), single mode, inside this item's worktree. Read it from the current step onward; never redo finished steps. All its rules still apply (scope, tests, visual check, ask before committing).{{#subagents}} **Steps 4–6 (code, tests, checks) go to a builder**, as `/task` says: one `swf-implementer` with `Item, Worktree, Branch, Base, Brief: <note>, Note, Commits allowed: no. Single item — report ≤ 10 lines. Resume: continue from Next.` — you read only its report. Don't read the diff to "catch up" in this session.{{/subagents}}

## In other agents (Codex, Gemini, Cursor, Copilot …)

MCP tool names may differ — use the equivalents listed in `../task/tracker.md`. software-factory subagents and `Explore` may be missing: do the search yourself; for a review, follow the reviewer definition's steps yourself only if I ask. Tag your Log lines with your tool name.
