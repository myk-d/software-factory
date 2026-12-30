# software-factory

A software factory for coding agents. Give it a tracker item — a GitHub or GitLab issue, a Jira or Azure DevOps work item, or a markdown task in your repo —
and the agent takes it through **context → plan → git worktree → code → tests → checks → pull request**, keeping a progress note that any agent can pick up.
Interactively, with your confirmation at the plan and at each commit, or unattended for a few items in a row, ending in draft PRs. **It never merges:** a person does.

Works with **Claude Code** (skills + subagents), **Codex, Gemini CLI / Antigravity, Cursor and Copilot** (skills in `.agents/skills`).
No dependencies beyond Node.js 18 and git. MIT licensed.

## Why

- **One way of working for every item and every agent.** Same steps, same note format, same PR ending — when one agent hits its usage limit, another continues from the note: `/task-continue ABC-12`.
- **Fewer tokens.** A project map instead of re-exploring the code for every item; build, lint and tests run by a script that shows the agent only the verdict or the failing lines; screenshots only in a separate visual-check agent; one item per session.
- **Your team's rules stay yours.** Tracker, branch and commit conventions, PR template, editable scope, project skills to load per area — all in one config. Nothing generated is committed.
- **A small main session.** The session that talks to you reads and plans; a builder agent writes the code in a clean context and answers in 10 lines. A note can't go to *review* unless the last check is green on the current code.
- **Honest verification.** Tests are mandatory for the item's scope; checks must be green before a PR; what couldn't be verified is written down, never faked.

## Install

See [INSTALL.md](INSTALL.md). In short: paste the INSTALL link into your agent, or

```bash
git clone https://github.com/myk-d/software-factory ~/software-factory
node ~/software-factory/bin/swf.mjs install-global
# in your project:
/swf-setup          # or: node ~/software-factory/bin/swf.mjs init --tracker github && … update
```

## Use

| Command | What it does |
|---|---|
| `/swf-map` | builds the project map once (`.swf/map/`: an overview ≤ 100 lines + a card per module), then refreshes only changed modules |
| `/task <id>` | one item: context (tracker + spec docs + map) → track (quick / standard / full) → plan, **waits for your yes** → worktree → a builder agent writes code and tests and runs `swf check` in a clean context (Claude Code) → visual check for UI → commits after your yes |
| `/task <id> <id> …` | several items: an analyst maps dependencies, items run in waves, one implementer agent each (Claude Code); other agents run them one by one |
| `/task-continue <id>` | resume from the note in any agent — after a usage limit, a crash or the next morning |
| `/task-review [--only code,security,ui,design]` | independent review in clean-context agents; code review by default |
| `/task-questions <id> …` | requirements review of a task, story or epic against the spec documents and today's code → questions for business analysts (blocking / to clarify / assumptions), ready to paste or post |
| `/pr` | checks, push, PR in GitHub / Azure Repos / GitLab, item linked, note moves to *review*; optional team announcement |
| `/pr-comments` | triage reviewer comments, apply the agreed fixes with tests, draft replies, post after your yes |
| `/night-prep <id> …` | evening interview before a night run: one question at a time (design-changing ones first), each with the agent's best guess. Answers go into the note as decisions, then the items are queued |
| `/swf-run <id> …` | unattended run of up to 3 items: risky or unclear items are parked with a question for you; the rest end in **draft** PRs |

Agents without slash commands: ask by name — "run the task skill for ABC-12".

### CLI (the skills call it; you can too)

| Command | |
|---|---|
| `swf worktree <id> --slug …` | branch from your pattern, worktree, local config files copied (never printed); reuses existing ones |
| `swf track <id> --files …` | `quick`, `standard` or `full` from cheap signals (file count, risky paths and words) — how much ceremony the item gets |
| `swf night add <id…>` / `status` / `run` / `schedule` | night runs: queue items in the evening, review the results in the morning — see below |
| `swf rules [<id>] [--files a,b]` | the scoped rules covering the item's changed files, one-line requirement each. Rules are `*.md` / `*.mdc` files with `description`, `globs` and `alwaysApply` in `.swf/rules`, `rules`, `.cursor/rules` or `.claude/rules`. The builder reads them before editing; the code review checks the diff against them |
| `swf stop-check <id>` | `ok` / `doubt — reasons`: does the evidence back the item's status (review without a green check or commits, waiting without a question, done without a merge, an unattended item in review without `## Review first`). Agents run it before leaving an item; doubts show in the night report |
| `swf feedback ["text"]` | agents note what made the factory itself hard to use (`~/.swf/feedback.md`); no text → the latest notes |
| `swf time [<id>]` | how long an item stood on each step and who it was waiting for: agent working, on you, blocked / PR open, no activity. Without an ID: the whole project |
| `swf lesson "<mistake>" [--item <id>]` / `close <L-n> "<check>"` | mistakes that slipped through (`<notes>/lessons.md`); says when a new one looks like a repeat |
| `swf origin --files <path:from-to>` | which commit, PR and item last changed these lines: where a bug came from |
| `swf reconcile <id>` | before resuming: the note vs git — uncommitted work, commits after the last checkpoint, a pushed branch with no PR in the note, commits only on the remote, a stale check. `/task-continue`, `/pr` and night runs call it first |
| `swf auto <id>` | `ok` / `no — reasons`: may `/swf-run` take the item without you |
| `swf cost <id>` | tokens the item has used so far |
| `swf check <id>` | format, build, tests in the item's worktree → `PASS` or the failing lines (`<id>.check.md`); cached per code state |
| `swf map status` | is the map fresh, stale (which modules) or missing |
| `swf note <id> --status review --pr <url>` | set a note's header fields (status, step, PR) |
| `swf notes sync` | close notes whose branch or PR is merged (merge commit, squash, Azure DevOps "Merged PR N") |
| `swf today` | the day's summary for a standup across projects: done, in review, in progress, waiting on you, commits |
| `swf dashboard --open` | local board at http://localhost:4327: every project's items by step, what waits on you, tokens per item (Claude Code); change status, answer the agent, copy the day summary |
| `swf browser-auth` | where the visual check keeps your app sign-in (`~/.swf/auth/`, outside the repo) |
| `swf doctor` / `swf update` | show / regenerate what's generated from the config |

## How it works

<p align="center"><img src="docs/img/how-it-works.svg" alt="How software-factory works: understand (context, requirements review, plan, your approval), build (worktree, code, tests, checks), ship (your approval of commits, pull request, review comments, you merge); every step checkpoints into a progress note read by the dashboard, swf today and /task-continue" width="100%"></p>

Every step writes to the item's progress note, so the work survives a usage limit, a crash or a switch to another agent.
`/swf-run` follows the same path unattended: items with unclear requirements or risky changes are parked with a question for you, the rest end in **draft** pull requests.

### What the agent leaves for your review

- **`## Review first`** in the note: what's hardest to undo, what ran, what wasn't checked, the decisions to know. It shows on "Ready to review" cards.
- **`## Rejected`**: approaches that failed, with evidence, so the next session doesn't retry them.
- **Setup or code:** `swf check` reports `FAIL (environment)` for a port in use, a service that isn't running or missing dependencies. That failure is never a `SAME FAILURE`, and the agent doesn't change code for it.
- **Premortem** in planning (`swf-premortem` for track `full`) and **refuted review findings** (`swf-refuter` for track `full` or `/task-review --refute`).
- **`## Cause`** on bugs: the change that caused it and what should have caught it. **`Rollback:`** in the plan for track `full`.
- **Repeated mistakes become checks:** when a lesson repeats, the agent proposes a lint rule, a test or a `checks.custom` command, and a text rule only as a last resort. Nothing is added without your yes.
- **`.swf/map/run.md`**: how to start the app and tell it's up, written by `/swf-map`.

### UI rules

`ui-rules.md` ships with the `task` and `pr-comments` skills. It covers radius and spacing scales, hierarchy, restrained color and decoration, and product identity, with a verification pass at 375, 768 and 1440 px. Your design system wins where the two differ.

### Night runs

Queue items in the evening; agents work through them overnight; you review in the morning.

```
swf night add 123 124 125        # or the "IDs → queue" field / "Tonight" button on the dashboard
swf night schedule --at 23:00    # once per machine: cron, or Windows Task Scheduler with wake-to-run
swf night status                 # queue, schedule, last night's results
```

- **Runs:** each item gets its own Claude Code process: `claude -p "/swf-run <id> --no-pr --night"`. That's the unattended run with a fresh context per item.
- **No pull requests at night.** An item ends on its branch, with commits, a green `swf check`, a code review and status `review`. Nothing is pushed. In the morning: `/task-continue <id>` for the visual check, then `/pr`.
- **Plan limits:** both usage windows of your plan come from Claude Code's stream, with percentage and reset time. When the 5-hour window reaches `night.fivePercent` (90) or the weekly one reaches `night.weekPercent` (65), everything stops at once, mid-item too.
- **The queue is for one night.** Items the run didn't reach don't roll over, because you may pick them up by day. They're listed in the morning report as "not reached", with an "Another night" button. An item someone is working on (lock held, or touched in the last half hour) is skipped.
- **Everything goes into the item's note** in the coordination folder, so a new session with `/task-continue <id>` picks it up. It's the whole run, not just the result:
  - steps go in the Log;
  - decisions are recorded with their reasons and the rejected alternatives;
  - every question the agent didn't wait on is written as `ASSUMED: question → answer taken — if instead …: what changes`;
  - the agent's closing report goes under `## Night runs`;
  - a `[night]` Log line names the session (`claude --resume …`);
  - a cut-off run leaves `NIGHT RUN CUT OFF` under Next, with the step to continue from.

  Before continuing, the agent checks your answers against its assumptions. An answer that contradicts what was done means it re-plans and reworks first.
- **Morning dashboard:** the Night panel shows the queue and, per item, the outcome (ready, waiting for you, failed, stopped by limit), the check and review verdicts, the number of assumptions, minutes, cost and the plan limits. "Resume session" copies `claude --resume …`, and "Another night" re-queues the item.
- **Safety:** the guard deny rules apply: no pushes to protected branches, no PR merges, no secrets. Permission mode is `night.permissionMode` (default `auto`, where a classifier reviews each action). Where `auto` isn't available, use `acceptEdits` with `night.allowedTools`. The machine is kept awake while the run lasts, but a laptop must stay plugged in.

### Under the hood

```mermaid
flowchart LR
    CFG[".swf/config.json<br/>+ core/defaults.json"] --> U(["swf update"])
    SK["core/skills · core/agents"] --> U
    AD["adapters/tracker/*.md<br/>adapters/vcs/*.md"] --> U
    U --> CL[".claude/skills + .claude/agents<br/>Claude Code"]
    U --> AG[".agents/skills<br/>Codex · Gemini · Cursor · Copilot"]
    U --> EX[".git/info/exclude<br/>nothing generated is committed"]
```

- `.swf/config.json` + [`core/defaults.json`](core/defaults.json) → `swf update` renders [`core/skills`](core/skills), [`core/agents`](core/agents) and the
  [tracker](adapters/tracker) and [code host](adapters/vcs) adapters into `.claude/` and `.agents/`, and lists them in `.git/info/exclude`.
- Each item gets a worktree (`../<repo>-worktrees/<id>`) and a progress note (`../<repo>-worktrees/_swf/<id>.md`) with a fixed header
  (`Status`, `Step`, `Branch`, `PR`, `Lock`) that scripts and the dashboard read, plus Summary, Context, Plan, Contracts, Decisions, Open questions, Tests, Verification, Next and Log.
- Statuses: `planning` → `in-progress` → `review` (PR open) → `done` (merged); `waiting` (a question for you) and `blocked` (waiting on someone else).

Full config reference: [docs/config.md](docs/config.md). Examples: [examples/](examples).

## Adding a tracker or code host

One markdown file: `adapters/tracker/<name>.md` (how to read an item, its parent and siblings, status sync, filing items) or `adapters/vcs/<name>.md`
(list / create PRs, review threads, replies). Look at the existing ones; `{{…}}` placeholders come from the config.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). software-factory runs locally under your control — read [SECURITY.md](SECURITY.md) for what it does and doesn't do, and how to report a vulnerability.

## License

[MIT](LICENSE)
