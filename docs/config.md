# `.swf/config.json` reference

Only write what differs from [`core/defaults.json`](../core/defaults.json): a copied default freezes it against later updates.
After any change run `swf update` (or ask the agent: `/swf-setup`).

## Project and agents

| Field | Meaning |
|---|---|
| `name` | shown on the dashboard and used for the saved browser sign-in file. Default: the folder name |
| `agents[]` | coding agents to generate for: `claude` (skills in `.claude/skills` + subagents in `.claude/agents`), `codex`, `gemini`, `antigravity`, `cursor`, `copilot` (all of these read `.agents/skills`; no subagents, so multi-item work runs one item after another) |
| `language.replies` / `.content` / `.announce` | language of replies to you / of notes, commits and PR text / of team-facing text (the PR announcement, questions for business analysts) |

## Tracker

| Field | Meaning |
|---|---|
| `tracker.type` | `github`, `jira`, `azure`, `gitlab` or `markdown` (tasks as files in the repo) |
| `tracker.label` | name used in skill descriptions (default per type) |
| `tracker.sync` | `true` → the agent updates item status at fixed moments (plan confirmed, waiting, PR created). Default `false`: many teams move items themselves |
| GitHub / GitLab: `tracker.repo` | `owner/name` of the issues' repository |
| Jira: `tracker.site`, `.project`, `.acField`, `.states`, `.tokenFile` | site URL, project key, the acceptance-criteria field if it's a separate field, status names if they differ from In Progress / In Review / Done, REST token file (only when neither the Atlassian MCP nor `acli` is available) |
| Azure: `tracker.org`, `.project`, `.fields`, `.fieldNotes`, `.states.active` / `.done` | organization, project, fields worth reading, notes on how the team uses them, state names for `sync` |
| markdown: `tracker.dir`, `.prefix` | folder of task files (`tasks`) and ID prefix (`T` → `T-12`) |
| `knowledge.docs[]` | folders with spec documents (PRD, architecture, epics, story files) — read-only context, the tracker wins on conflicts |
| `knowledge.bmad` | `true` when the team plans with BMAD: its artifacts (in `knowledge.docs`) are read as context, never edited, and BMAD workflows are never run |
| `knowledge.wiki` | Azure DevOps: read linked wiki pages |

## Code host

| Field | Meaning |
|---|---|
| `vcs.type` | `github` (`gh`), `azure` (Azure Repos via the ADO MCP or `az`), `gitlab` (`glab`), `local` (no pull requests, no worktrees: commits on the base after your OK) |
| `vcs.repo` / `.org` / `.project` | repository identifiers |
| `vcs.itemLink` | how the PR description links the item, e.g. `Jira: <ref>` |

## Git and workspace

| Field | Meaning |
|---|---|
| `git.remote` / `.base` | remote and base branch |
| `git.branch` | branch pattern; `{initials}` = lowercased `git config user.name`, `{id}`, `{short-kebab-description}` |
| `git.integrate` | `merge` or `rebase` when the branch is behind its target |
| `git.commit` | commit message convention, in words |
| `git.worktrees` | `true`: one git worktree per item (default); `false`: work in the main checkout |
| `git.excludeFiles` | generated files go to `.git/info/exclude` (default `true`) — nothing generated is committed |
| `paths.worktrees` / `.notes` | where worktrees and progress notes live (`{repo}` = repository folder name). Notes outside the repo survive branch switches |
| `copyIgnored[]` | globs of git-ignored local files copied into each worktree (`.env`, `appsettings.Development.json` …). Their contents are never printed |
| `worktreeSetup[]` | steps after creating a worktree, in words or commands (`npm ci`) |
| `scope.editable[]` / `.rules[]` | what agents may edit, and project rules repeated in every skill |

## Guard — limits enforced by Claude Code

`swf update` writes deny rules into the main checkout's `.claude/settings.local.json` (only when `claude` is in `agents`): no `git push` to the base, the default target or `main` / `master` / `develop` / `development` / `staging` / `production`, no force-push (`--force-with-lease` stays allowed), no PR merge through `gh`, `glab` or `az`, no reading or editing the `copyIgnored` files or `~/.swf/auth`. Only rules it wrote are ever changed or removed; yours stay.

| Field | Meaning |
|---|---|
| `guard.enabled` | `false` → no rules (default `true`) |
| `guard.protectedBranches[]` | branches no push may target (the list above) |
| `guard.deny[]` | extra rules in Claude Code's format, e.g. `Bash(terraform apply *)` |

Bash rules match the command as the agent writes it, so they stop the usual forms, not every possible one: they are a second line behind the skills, not a sandbox.

## Rules

| Field | Meaning |
|---|---|
| `rules.dirs[]` | where `swf rules` looks for rule files (default `.swf/rules`, `rules`, `.cursor/rules`, `.claude/rules`) |

## Night runs

| Field | Meaning |
|---|---|
| `night.until` | stop starting items after this time (default `07:00`) |
| `night.maxItems` | items per night (default 6) |
| `night.itemMinutes` | time limit per item (default 90) |
| `night.fivePercent` / `night.weekPercent` | stop everything at this share of the plan's 5-hour (90) / weekly (65) usage window |
| `night.permissionMode` | Claude Code permission mode for the night (default `auto`; or `acceptEdits` with `allowedTools`) |
| `night.allowedTools[]` | passed as `--allowedTools`, e.g. `Bash(npm test *)` |
| `night.model` / `night.claude` | model to use; path to `claude` if it isn't on `PATH` |

## Checks

| Field | Meaning |
|---|---|
| `checks.build` / `.test` / `.format` | commands run by `swf check` (step 6 of `/task`, `/pr`, `/pr-comments`, `/swf-run`). The agent sees only `PASS` or the failing lines; a second run with no code change answers from cache. No `\| tail` needed (it's stripped). A value with `<placeholders>` or a trailing `(prose)` is a description: the script skips it and the agent runs it by hand |
| `checks.commands.{build,test,format}` | real commands for `swf check` when the fields above are descriptions |
| `checks.custom[]` | `{ "name", "run", "why" }` — your own commands for `swf check`: a repeated mistake turned into a check. They run in the worktree after format; a non-zero exit fails. Adding or changing one invalidates the last green check |
| `checks.extra[]` | other rules for step 6, in words |
| `checks.timeoutMinutes` | per command (20) |

## Skills, docs and PRs

| Field | Meaning |
|---|---|
| `skills.map[]` | `{ "when": "<files/area>", "use": "<project skill>" }` — loaded only when matching files are touched |
| `skills.notes[]` | other conventions, one line each |
| `docs.tests` / `.visualCheck` / `.reviewChecklist` / `.prRules` | project files (e.g. `.swf/local/tests.md`) that replace the generic ones |
| `docs.prChecklist` / `.naming` | project docs referenced by path |
| `leftovers[]` | what `/pr` scans the diff for |
| `pr.title` / `.defaultTarget` / `.template` / `.noAiMention` | PR title pattern, default target, template path, and whether PR text must not mention AI |
| `announce.enabled` / `.header` / `.rules[]` | a ready-to-paste team announcement after each PR |
| `review.default[]` | reviewers for `/task --review` and `/task-review` (`code`; `security`, `ui`, `design` on request) |
| `review.requirements` | `true` (default): `/task` and `/swf-run` review the requirements at the analysis step and bring questions for business analysts to the plan; `false`: only on `/task-questions` |
| `visual.url` / `.viewports[]` | app URL for the browser check (empty → the agent asks once) |
| `models.*` | Claude Code subagent models: `analyst`, `implementer`, `visual`, `reviewer`, `security` |
| `multi.maxParallel` | parallel implementer agents in multi mode (1) |
| `dashboard.autoOpen` / `.port` | start the local board in the background when a task starts (`true`, 4327) |
| `tracks.quickMaxFiles` / `.riskyPaths[]` / `.riskyWords[]` | `swf track`: up to this many files with no risky path or word is `quick` (4); extra globs and words on top of the built-in ones (migrations, auth, payments, dependencies …) |
| `auto.maxItems` / `.fixAttempts` / `.maxFiles` / `.risky[]` / `.parkAlso[]` | `/swf-run` limits and what makes it park an item for you |
| `auto.tracks[]` | tracks `swf auto` lets run without you (`quick`, `standard`) |
