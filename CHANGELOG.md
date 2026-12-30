# Changelog

## 0.9.0 — 2026-12-30

- Time per step: cards and details on the dashboard, and `swf time [<id>]`, show how long an item stood on each step and who it was waiting for (agent, you, a blocker or open PR, no activity). Recorded from now on in `<notes>/timeline/`; earlier items have no history.
- `swf lesson` records mistakes that slipped through and names possible repeats. For a repeat the agent proposes a check first and a text rule last.
- `checks.custom` in the config: your own commands in `swf check`, each with the reason it exists. Changing them invalidates the last green check.
- `swf origin --files <path:from-to>` lists the commit, PR and item behind the given lines. Bug items get a `## Cause` section: what caused it and what should have caught it.
- Track `full` plans need a `Rollback:` line. `swf stop-check` flags an item in review without one, and `/pr` puts it in the description.

## 0.8.0 — 2026-12-29

- UI rules for web interfaces (`core/shared/ui-rules.md`, shipped to the `task` and `pr-comments` skills). They cover shape and spacing (radius scale, inner = outer − gap, no pills everywhere, a 4–48 px spacing scale), layout and hierarchy (shared grid, one focal point, secondary text contrast ≥ 4.5:1), color and decoration (no default blue-purple gradients or glow, no nested cards, state never by color alone) and product identity (no invented data). The project's design system and designs take priority.
- The implementer follows them, `swf-reviewer-ui` checks what the code shows, and the visual check takes screenshots at 375, 768 and 1440 px, runs the checklist, and reports what it checked and fixed. Without a browser it says so and never claims a pass.
- Default viewports are now `375x812`, `768x1024`, `1440x900`.

## 0.7.0 — 2026-12-26

- `## Review first` in the note: when an item leaves the agent with work done, it writes what's hardest to undo, what it ran to check, what it didn't check and the decisions to know. The dashboard shows it on "Ready to review" cards, and `swf stop-check` flags unattended items in review without it.
- `## Rejected` in the note: hypotheses and approaches that didn't work, with their evidence. A `SAME FAILURE` puts the approach there, and resumed sessions don't retry it without new evidence.
- `swf check` tells setup failures from code failures (port in use, service down, dependencies or tools missing, no network, Docker, test browser). It reports `FAIL (environment)`, doesn't count it as `SAME FAILURE`, and the implementer doesn't change code for it.
- `swf reconcile <id>` compares the note with git before resuming: uncommitted work, commits after the last checkpoint, a pushed branch without a PR, remote-only commits, a stale check. `/task-continue`, `/pr` and night runs call it first.
- Premortem in planning: track `standard` names the likeliest failure from four lenses, and track `full` runs the new `swf-premortem` agent (four seats, two rounds).
- `swf-refuter` agent: for track `full` or `/task-review --refute`, it tries to disprove each Blocker or Major finding by running the code. Refuted findings are shown in one line each.
- `/night-prep <ids>`: an evening interview that asks one question at a time, records the answers in the notes and queues the items.
- `/swf-map` writes `.swf/map/run.md`, which says how to start the app and how to tell it's up. The visual check asks for that exact command.
- Protocol: a correction made twice becomes a proposed one-line rule, and each item ends with "what would I have needed to see?".

## 0.6.1 — 2026-12-26

- Dashboard: header fields separated by a single space (as Antigravity writes them) are read correctly. Branch, worktree and base no longer run together.
- Dashboard: an item in `review` without a PR (e.g. after a night run) goes to a new "Ready to review" column, with the next steps on the card.
- Dashboard: tokens of a night session are counted to its item through the note's `Session:` field, and numeric work item IDs (Azure DevOps) are recognised in task commands. The item a night run is on now shows as live, never as paused.
- `swf dashboard --ensure` replaces an older running version after an update. The open tab reconnects and no new tab opens.
- New header fields go after the existing ones, even when a blank line follows the title.

## 0.6.0 — 2026-12-26

- `swf rules`: scoped rule files (`description`, `globs`, `alwaysApply`) matched against the item's changed files. The builder reads the matching descriptions before editing and the code review checks against them.
- `swf check` keeps failures on record. The report has a History section, a pass after failures says `Recovered after …`, and a pass on a re-run with no code change says `FLAKY`. `/pr` names the failures and what fixed them.
- `swf stop-check`: before an item is left in review, parked or done, the evidence must back the status. Doubts show in the night report.
- `swf feedback`: agents note friction with the factory itself in `~/.swf/feedback.md`.
- Code review flags a source file that grows past 1,000 lines without a reason. Multi mode merges items that share files and have nothing separating them.

## 0.5.0 — 2026-12-26

- Night runs: `swf night add|remove|status|run|schedule`. Queued items run overnight with Claude Code in print mode, one process per item, ending on their branch without a push or PR. The run stops at the 5-hour (90%) or weekly (65%) plan limit. `schedule` uses cron, or Windows Task Scheduler with wake-to-run. The dashboard has a Night panel with resume and re-queue actions.
- The queue lasts one night. Items the run didn't reach are listed in the report, not rolled over, and items in progress by day are skipped.
- `/swf-run --no-pr` and `--night`.
- The note records the whole run: steps, decisions with alternatives, `ASSUMED:` answers to questions the agent didn't wait on, and the agent's closing report. Your answers are checked against the assumptions before work continues.

## 0.4.0 — 2026-12-22

- Guard: in Claude Code, `swf update` writes deny rules into `.claude/settings.local.json` — no pushes to protected branches, no force-push, no PR merges, no reading or editing local secret files. Enforced by Claude Code, not by the prompt; only the rules swf wrote are ever changed. `guard` in the config turns it off or adds rules.
- `swf check` calls out the same failure repeated after a code change, so the agent changes its approach or stops instead of spending attempts.
- `swf review <id> stamp|status`: reviews are tied to the code they reviewed; `/pr` says when the code changed after the review.

## 0.3.1 — 2026-12-15

- Windows: no more console windows flashing while a task runs — every git, check and browser call from the CLI and the dashboard starts hidden.

## 0.3.0 — 2026-12-13

- The autonomous run (`/swf-run`) keeps its own session small: per item a builder agent reads the item and plans (`Context only`), then builds, tests and runs the checks; the run only orders, gates and reports.
- `/task-continue` and `/pr-comments` hand code changes to the builder agent too.
- New `swf-qa-edge` agent: tries to break the change with edge-case tests from the AC and the diff, plus manual steps. Runs for the `full` track or on request.
- Dashboard: the item's track on each card; a warning for an item in review without a green check.
- CI: `npm test` on Node 18, 20 and 22 for every pull request.

## 0.2.0 — 2026-12-13

- `/task`: a builder agent writes the code and tests and runs the checks in a clean context; the main session reads and plans.
- Tracks: `swf track` picks `quick`, `standard` or `full` from the files and words of an item; a quick item skips the requirements review and reviewers.
- `swf worktree` (branch, worktree and local config files in one step), `swf auto` (may an item run without you), `swf cost` (tokens per item).
- A note can't move to review unless the last check is green on the current code.

## 0.1.1 — 2026-12-11

- The dashboard starts once per machine: a cheap ping instead of a full state request, and an atomic start lock.

## 0.1.0 — 2026-12-10

- First version: `/swf-setup`, `/swf-map`, `/task`, `/task-continue`, `/task-review`, `/task-questions`, `/pr`, `/pr-comments`, `/swf-run`; GitHub, Jira, Azure DevOps, GitLab and markdown trackers; GitHub, Azure Repos, GitLab and local code hosts; Claude Code, Codex, Gemini, Cursor and Copilot; the `swf` CLI and a local dashboard.
