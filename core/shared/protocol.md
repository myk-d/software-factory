# Progress note protocol

Shared by `/task`, `/task-continue`, `/task-review` `/swf-run` and every software-factory agent, in any coding agent (Claude Code, Codex, Gemini, Cursor, Copilot …).
The note is how work survives a usage limit: any tool can pick it up with "continue with task <id>".

## Where

`<main-checkout>/{{paths.notes}}/<id>.md` (main checkout = parent of `git rev-parse --path-format=absolute --git-common-dir`).
Siblings: `<id>.brief.md` (multi-mode context), `<id>.review-<role>.md` (reviews), `plan.md` (multi-mode run).

## Format

The header lines are parsed by tools: keep their order and spelling.

```markdown
# <id> — <title>
Run: task | multi | auto   Status: planning | in-progress | waiting | blocked | review | done
Step: <n> — <step name>   Updated: <YYYY-MM-DD HH:mm>   Agent: <claude | codex | gemini | cursor | copilot | …>
Branch: <branch>   Worktree: <path>   Base: <base>
PR: <url>   (only once the PR exists)
Lock: <tool> <YYYY-MM-DD HH:mm> | free

## Summary
(2–3 lines for a person skimming a board: what the item changes for the user, where it stands now. Written at step 1, rewritten at every checkpoint.)
## Context
(source files/pages used (story file, wiki), numbered AC verbatim, relevant technical analysis, decisions from comments, siblings in the same story (if the tracker has them), design links with node IDs or "no design", dependencies with state)
## Plan
## Files changed
## Contracts
(components + parameters, services + signatures, endpoints + DTOs, resource keys, CSS classes/tokens, icons)
## Decisions & assumptions
(one line each: `- <decision> — why; rejected: <alternatives>`. A choice made instead of asking: `- ASSUMED: <question> → <answer taken> — if instead <other answer>: <what changes in the approach>`. Never delete them: my answers are checked against them.)
## Rejected
(hypotheses and approaches tried and dropped, one line each: `- <hypothesis or approach> — rejected: <evidence: what ran, what it showed>`. A `SAME FAILURE` from `check` puts the failed approach here. Read it before trying a fix; never retry a rejected approach without new evidence.)
## Open questions / blockers
(one line each: `- <question or blocker> — waiting on <me | id | service>`; empty section = none. Keep it current: the dashboard shows it.)
## Cause
(bugs only: `- Caused by: …`, `- Should have been caught by: …`)
## Tests (added / updated, what they cover)
## Verification
## Review first
(written when the item leaves your hands with work done — finished, in review, or parked mid-way. ≤ 8 lines, from the evidence, not from memory: `- Hardest to undo: <change> — why`, `- Ran to check: <check / test / command> → <result>`, `- Not checked: <what and why>`, `- Decisions to know: <the ones that change what I review>`. I read this before the code.)
## Next
(1–3 concrete lines; waiting for the user → start with "WAITING: <exact question>")
## Log
- MM-DD HH:mm [tool] step n: what was done / result
```

In multi mode `Context` lives in `<id>.brief.md`; the note keeps the other sections — `Summary` included, written from the brief.

## Steps (names used in `Step:`)

1 context · 2 plan · 3 worktree · 4 implement · 5 tests · 6 verify · 7 finish

## Status — what each one means on the board

- `planning` steps 1–2 · `in-progress` steps 3–7 (step 7 finished = ready for commit / `/pr`, stays `in-progress`)
- `waiting` — a question to me (`WAITING:` in Next) · `blocked` — waiting on someone else (Open questions says who)
- `review` — PR opened, waiting for merge (`/pr` sets it with the PR link) · `done` — merged, or closed by me

Never set `done` before the PR is merged: the board then can't tell finished work from work waiting for review.

## Checkpoint = update the note

Do it at the end of every step; after each finished chunk (component done, tests green, build green, visual-check result);
before every question or wait (with `WAITING:` in Next, `Status: waiting`); right after the user decides. Not after every edit.

At a checkpoint: update `Step`, `Status`, `Updated`, `Agent`; overwrite `Summary` and `Next`; keep `Open questions / blockers` current; append **one** Log line (≤ 120 chars);
update the other sections only if they changed.

## Friction with the factory itself

A factory script, skill or instruction made the work materially harder — a command that failed or misled, missing context agents routinely need, an instruction that sent you the wrong way — and you can say how it could be better: `node {{swfBin}} feedback "<what happened, where, the improvement>" --item <id>`. Then carry on; don't mention it unless I ask. At most three per session, one per root cause. Not for the project's own bugs; never secrets, code, personal data or blame.

**A mistake that slipped through is a lesson.** I corrected you, a reviewer found a Blocker / Major, or a bug reached the base → `node {{swfBin}} lesson "<the class of mistake, one sentence>" --item <id>`. It prints `POSSIBLE REPEAT` and it really is the same mistake → propose what stops it for good, the strongest kind that fits:

1. **a check** — a lint rule, a test, or a command under `checks.custom` in `.swf/config.json` (`{ "name", "run", "why" }`; `check` runs it on every item, from the worktree). It must pass on the base today and fail on the mistake: show me both runs;
2. **code that makes it hard to write** — a shared helper or type to use instead;
3. **a text rule** — only when no command can tell: `.swf/rules/<topic>.md` (frontmatter `description:` + `globs:`) or a line in CLAUDE.md.

Show it; add it only after my yes, then `node {{swfBin}} lesson close <L-n> "<what prevents it>"`. In an autonomous run don't add it: put the proposal under Open questions only if it blocks, otherwise under `Review first`.

**What was missing.** Once per item, when it leaves your hands, ask yourself: what would I have needed to see to get this right the first time? A log, a doc, a startup step, a convention → propose it for the map or a rule in one line in your summary; a gap in the factory → `feedback`. Nothing → say nothing.

## Lock

- Starting or resuming work → `Lock: <tool> <now>`. Finishing, waiting for the user, or stopping → `Lock: free`.
- Found a lock by another tool updated less than 30 minutes ago → ask the user before taking over.
  Older → take it over and log `took over stale lock from <tool>`.

## Keep it cheap

Most tokens go into a session's context, re-read on every turn — not into the skills. So:

- **One work item per session.** After `/pr`, after a finished multi wave, or once the conversation has been compacted, tell me in one line: `/clear`, then `/task-continue <id>` — the note carries everything, and a fresh session costs a fraction of a long one.
- **No images in the main session.** Screenshots, design frames and browser driving happen in the `swf-visual-check` agent (Claude Code), which reports in text; never `Read` a `.png` here. Without subagents: at most one screenshot per changed screen, never re-opened.
- **Read narrow:** the project map (`.swf/map/`) before searching; `grep -n` then `sed -n a,bp`, not whole files; build and suite runs via `node {{swfBin}} check <id>` (verdict only), filtered test runs quiet (`| tail -n 30`); never `cat` lockfiles, builds or logs.

No code, diffs, stack traces or command output in the note — git and the files have them.
Under ~150 lines; when Log passes 25 lines, merge the oldest entries into one summary line.

## Header fields by script

Change `Status`, `Step`, `PR` and `Lock` with `node {{swfBin}} note <id> --status <status> --step "<n — name>" [--pr <url>]` — it also sets `Updated` and frees the lock for waiting / blocked / review / done, and the dashboard reads exactly these fields. Keep the header lines; a note without them is not shown as a task. Several items in one run → each item's note gets its own updates, not only `plan.md`. Notes left open after a merge: `node {{swfBin}} notes sync` closes those whose branch or PR is in the base (merge commit, squash, Azure DevOps "Merged PR <n>").

