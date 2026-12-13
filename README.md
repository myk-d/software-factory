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
| `/swf-run <id> …` | unattended run of up to 3 items: risky or unclear items are parked with a question for you; the rest end in **draft** PRs |

Agents without slash commands: ask by name — "run the task skill for ABC-12".

### CLI (the skills call it; you can too)

| Command | |
|---|---|
| `swf worktree <id> --slug …` | branch from your pattern, worktree, local config files copied (never printed); reuses existing ones |
| `swf track <id> --files …` | `quick`, `standard` or `full` from cheap signals (file count, risky paths and words) — how much ceremony the item gets |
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
