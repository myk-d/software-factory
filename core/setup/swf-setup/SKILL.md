---
name: swf-setup
description: Set up or reconfigure software-factory in the current project — detect the repository, tracker, stack and checks, migrate existing task/PR skills, ask only what's missing, write .swf/config.json and generate the skills for the coding agents in use. Use when the user says "set up software-factory", "/swf-setup", "install the factory here", or wants to change its config.
---

# software-factory setup

Home: `{{swfHome}}` (version {{swfVersion}}). CLI: `node {{swfBin}}`.
Trackers: {{trackers}}. Code hosts: {{vcses}}. Agents: {{agentList}}.

**Talk to the user in their language.** The config is JSON with English values.

Goal: a correct `.swf/config.json` with as few questions as possible. Detect and migrate first, ask second.

## 0. Where am I

- Project root = `git rev-parse --show-toplevel`. Not a git repo → ask whether to `git init` first.
- `.swf/config.json` exists → **edit mode**: read it, ask what to change (or apply what the user already said), show the change, then go to step 5. Don't re-ask everything.
- The full field reference: `{{swfHome}}/docs/config.md`. Examples: `{{swfHome}}/examples/`.

## 1. Detect (silently, no questions yet)

| What | How | Gives |
|---|---|---|
| code host | `git remote get-url origin`: `github.com` → `github`; `dev.azure.com` / `visualstudio.com` → `azure` (org, project, repo from the URL); `gitlab` → `gitlab`; no remote → `local` (no PRs, no worktrees) | `vcs.*` |
| tracker | GitHub/GitLab → their issues are the default guess; Azure → Azure Boards; `jira` in branch names, PR titles (`git log --oneline -50`) or CONTRIBUTING → Jira (keys like `ABC-123` give the project); a `tasks/` folder of `*.md` → markdown | `tracker.*` — always confirm in step 3 |
| base branch | `git symbolic-ref refs/remotes/origin/HEAD`; presence of `development` / `develop` / `main` on origin | `git.base`, `pr.defaultTarget` |
| branch style | `git branch -r` names (`feature/…`, `<initials>/<id>-…`) | `git.branch` |
| commit style | `git log --oneline -30` (conventional commits? ticket key in subject?) | `git.commit` |
| stack and checks | `package.json` scripts (build, test, lint, typecheck, format:check), `*.sln`/`*.csproj` (`dotnet build`, `dotnet test`), `pyproject.toml`/`pytest`, `go.mod`, `Cargo.toml`, `pom.xml`/`build.gradle`, `Makefile` targets; monorepo → the commands per package or a root script | `checks.build` / `.test` / `.format` (real commands) |
| ignored config | `git ls-files --others --ignored --exclude-standard` filtered to `.env*`, `appsettings*.json`, `local.settings*.json`, `*.local.*` (**names only — never open them**) | `copyIgnored` |
| PR template | `.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE/*`, `.azuredevops/pull_request_template/*`, `.gitlab/merge_request_templates/*` | `pr.template` |
| project docs | `CONTRIBUTING.md`, `docs/**/*review*`, `*naming*`, `*conventions*` | `docs.prChecklist`, `docs.naming` |
| spec documents | folders with `prd*.md`, `architecture*`, `epics*`, `stories/`, `specs/`, `adr/` (names only) | `knowledge.docs` (read-only for agents) |
| BMAD | `_bmad/`, `.bmad-core/`, `.bmad-method/`, `_bmad-output/`, `bmad*` skills or commands | `knowledge.bmad: true` + its artifact folders in `knowledge.docs` — confirm in step 3 |
| project skills | `.claude/skills/*/SKILL.md`, `.agents/skills/*/SKILL.md` without the software-factory banner — frontmatter `name` + `description` only; skip BMAD's own skills (planning tools, not code skills) | `skills.map` |
| agents in use | `.claude/` → claude; `AGENTS.md` / `.codex/` → codex; `GEMINI.md` / `.gemini/` → gemini; `.cursor/` → cursor; `.github/copilot-instructions.md` → copilot | `agents` |
| old task skills | `.claude/skills/{task,task-continue,task-review,pr,pr-comments}` **without** the banner | migration (step 2) |

**Checks.** `swf check` runs `checks.build` / `.test` / `.format` itself and shows the agent only the verdict, so they must be real, runnable commands (with `cd <subfolder> &&` when needed, no `| tail`). Run each once now to confirm it passes on the base; one that can't be a single command (per-project, needs a placeholder) → describe it in plain words with `<placeholders>`: the script then leaves it to the agent.

## 2. Migrate old skills (if found)

Hand-written task/PR skills hold project knowledge. Read them fully and extract: tracker identifiers and fields worth reading (`tracker.fields`, `tracker.fieldNotes`); worktree and notes folders, base, branch pattern, commit style (`paths.*`, `git.*`); files to copy into worktrees (`copyIgnored`); worktree setup steps (`worktreeSetup`); editable scope and its rules (`scope.*`); check commands (`checks.*`); "load skill X when touching Y" (`skills.map`); PR title, target, template, leftovers, team announcement (`pr.*`, `leftovers`, `announce.*`).

Long project rule files go to `.swf/local/` and are referenced from `docs`: tests → `docs.tests`, design + visual check → `docs.visualCheck`, review checklist → `docs.reviewChecklist`, how to fill the PR template → `docs.prRules`. Copy them almost as is, replacing old skill names only.

## 3. Ask only what's still unknown

Use the question tool if there is one (≤ 4 questions per round, recommended option first); otherwise plain text. Typical:

1. Tracker: confirm the guess; Jira → site (`https://<name>.atlassian.net`) and project key; Azure → org and project; markdown → folder (default `tasks`) and ID prefix. And: may the agent update item status (`tracker.sync`, default off — many teams move items themselves)?
2. Agents used in this project (default: the ones detected, else Claude Code).
3. Does the team plan with **BMAD**? (Ask even when nothing was detected — the artifacts may live elsewhere.) Yes → `knowledge.bmad: true` and where its artifacts are (`knowledge.docs`, e.g. `_bmad-output`, `docs`); agents then read them as context and never touch them.
4. Languages: replies to you; content (notes, commits, PR text); team-facing text (announcements, questions for business analysts) — default English for all.
5. Editable scope, if not obvious (default: the whole repository).

Optional, only if the user mentions it: a team announcement after each PR (`announce`), reviewers by default (`review.default`), visual check URL (`visual.url`).

Never ask for secrets or tokens — the agent uses the user's signed-in CLIs (`gh`, `glab`, `az`, `acli`) or MCP servers. Never guess an org, site or project key — ask.

## 4. Confirm

Show a compact summary (not the whole JSON): tracker, code host, base → branch pattern, worktrees + notes folders, scope, checks (and whether each passed), copyIgnored, local docs, agents, which old skills will be replaced. Wait for "yes" / corrections.

## 5. Write and generate

1. Write `.swf/config.json` (tabs, keys in the order of `docs/config.md`) and any `.swf/local/*.md`. Only values that differ from the defaults (`{{swfHome}}/core/defaults.json`) — copying a default freezes it against later updates.
2. Old skills that software-factory now generates: move them to `.swf/backup/<date>/` (move, don't delete) — only after the user agreed in step 4.
3. `node {{swfBin}} update` — writes the skills, agents and `.git/info/exclude` entries (nothing is committed). Show its output.
4. `node {{swfBin}} doctor` — every doc points where expected.

## 6. Report (≤ 10 lines)

What was generated and how to use it: `/swf-map` once (cheaper context for every task), then `/task <id> [<id>…]`, `/task-continue <id>`, `/task-review`, `/pr`, `/pr-comments`, `/swf-run <id> …` for an unattended run that ends in draft PRs. In agents without slash commands, the same by name ("run the task skill for ABC-12"). After updating software-factory: `node {{swfBin}} update` in the project.
