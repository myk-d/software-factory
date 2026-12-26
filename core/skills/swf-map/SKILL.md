---
name: swf-map
description: Build or refresh the project map — a ≤ 100-line overview (stack, commands, structure, conventions, risky places) plus one short card per module — so /task, the analyst and the implementers read the map instead of exploring the code every time. Refreshes only the modules changed since the last map. Use for /swf-map, "map the project", "онови карту", or when /task says the map is missing or stale.
argument-hint: "[--rebuild]"
---

**Language:** replies in {{language.replies}}; the map in {{language.content}}.

The map lives in the main checkout's `.swf/map/` (main checkout = parent of `git rev-parse --path-format=absolute --git-common-dir`), local and never committed:

```
.swf/map/map.json          {"modules":[{"name":"api","paths":["src/api/**"]}, …], "ignore":["docs/**"]} — commit and date set by `swf map stamp`
.swf/map/overview.md       ≤ 100 lines
.swf/map/run.md            ≤ 25 lines — how to start and check the running app
.swf/map/modules/<name>.md ≤ 40 lines each
```

{{#subagents}}**Cheap work:** if this session runs on Opus, do steps 2–3 in one `general-purpose` agent with `model: {{models.analyst}}` (give it this skill's path and the status line), and keep only its one-line result.

{{/subagents}}## Steps

1. `node {{swfBin}} map status` → `missing`, `fresh`, or `stale: <modules>; <n> file(s) outside modules`. `fresh` and no `--rebuild` → say so and stop.
2. **missing** (or `--rebuild`) → build it:
   - the tree: `git ls-files` grouped by top folders (counts, no file contents); the manifests (package.json, *.sln / *.csproj, angular.json, platformio.ini, pyproject, go.mod…), README, CLAUDE.md / AGENTS.md;
   - choose 3–15 modules by responsibility (not one per folder) and write `map.json` with their path globs; every source file falls into a module, generated / vendored / docs folders go to `ignore`;
   - per module read only entry points and public surfaces (exports, routes, controllers, components, schemas, DI registrations) — `grep -n` and `sed -n` ranges, never whole large files — and write its card;
   - write `overview.md` and `run.md`.
{{#knowledge.docs}}   - spec documents ({{knowledge.docs}}) are not code: put their folders in `ignore` and name them once under Structure.
{{/knowledge.docs}}3. **stale** → rewrite only the listed modules' cards from their changed files (`git diff --stat <map commit>` to see them), put new files into a module (or a new one) in `map.json`, touch `overview.md` only if the stack, commands or structure changed.
4. `node {{swfBin}} map stamp` — records the current commit and lists tracked files in no module (add them, or to `ignore`, and stamp again). `map status` must now print `fresh`.
5. Tell me in one line: modules, and what changed.

## overview.md

```
# <project> — map
Summary: <what it is, for whom, in one line>

## Stack
## Commands (install, dev, build, test, lint — exact)
## Structure (top folders → module, one line each)
## Modules (name — responsibility — card link)
## Conventions (naming, state, errors, i18n, styling, tests — one line each)
## Risky places (auth, payments, migrations, generated code, things not to touch)
```

## Module card

```
# <module>
Summary: <responsibility in one line>
Paths: <globs>
Entry points: <file — what it exposes>
Depends on: <modules, external services>
Data: <entities, collections, tables it owns>
Notes: <gotchas, patterns to copy, where its tests live>
```

## run.md

How a person (or the visual check) starts this app and knows it is up — so nobody rediscovers it per item:

```
# <project> — run
Start: <exact command(s), from which folder>
Needs first: <database, emulators, other services, a build step — or none>
Config: <env / config file names it reads (names only, never contents)>
URL: <url and port>   Ready when: <a URL that answers, or a log line>
Sign-in: <none | how a test user signs in (no secrets)>
Gotchas: <startup quirks: ports, slow first build, flags>
```

From manifests, scripts, README, docker-compose and launch configs; never start the app yourself. A line you can't settle from files → `?` and ask me once at the end; my answer goes into the file. `stale` refresh → touch `run.md` only when scripts, ports or services changed.

Facts only, from files you read; no guesses, no code blocks longer than one line. Never read git-ignored config files ({{copyIgnored}}).
