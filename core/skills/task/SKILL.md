---
name: task
description: Take one or more {{tracker.label}} work items by ID — read their context, plan, set up a git worktree per item, implement, test, verify and prepare commits. One ID runs in this session; several IDs run in dependency waves with one agent per item. Invoke only by name (/task).
argument-hint: <id> [<id> ...] [--base <branch>] [--max-parallel <n>] [--review[=code,security,ui,design]] [notes]
disable-model-invocation: true
---

Work items: **$ARGUMENTS**

**Language:** replies to me in {{language.replies}}; notes, briefs, agent prompts, commit messages and code comments in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

## Mode

- **One ID → single mode.** You read and plan in this session.{{#subagents}} After my yes, a builder agent (`swf-implementer`) writes the code and tests and runs the checks in a clean context, so this session stays small (step 4–6).{{/subagents}}{{^subagents}} Then you build it yourself.{{/subagents}} Other agents only as described below (requirements review, visual check, reviewers; an `Explore` agent for a genuinely wide code search).
{{#subagents}}- **Several IDs → multi mode.** You orchestrate (section M); agents implement. Keep your own context small: you never read raw tracker data, explore code or drive the browser yourself. If subagents turn out to be unavailable, fall back to running the items one after another in single mode.
{{/subagents}}{{^subagents}}- **Several IDs →** this agent has no software-factory subagents: run them one after another in single mode, in dependency order, each to a finished checkpoint, and tell me after each.
{{/subagents}}
Flags: `--base <branch>` (default `{{git.remote}}/{{git.base}}`); `--max-parallel <n>` (multi, default **{{multi.maxParallel}}**); `--review` runs the default reviewers ({{review.default}}) after implementation, `--review=code,security,ui,design` picks them. **Without `--review` no reviewer runs** — at the end, offer `/task-review`.

## Project context (no need to ask)

{{#dashboard.autoOpen}}- **Dashboard:** when you start (before step 1 or M1), run once `node {{swfBin}} dashboard --ensure --open --port {{dashboard.port}}`. It returns immediately; ignore its output and any failure — never let it block the work.{{/dashboard.autoOpen}}
- Tracker: [tracker.md](tracker.md). Progress notes: [protocol.md](protocol.md) — follow it at every checkpoint.{{#tracker.sync}}
- **Tracker status sync:** follow the "Status sync" table in [tracker.md](tracker.md) at the moments it lists (plan confirmed, waiting for me, blocked). One call each; a failed call never blocks the work.{{/tracker.sync}}
- Main checkout = parent of `git rev-parse --path-format=absolute --git-common-dir`. Worktree = {{#git.worktrees}}`<main-checkout>/{{paths.worktrees}}/<id>`{{/git.worktrees}}{{^git.worktrees}}none — the main checkout{{/git.worktrees}}. Notes = `<main-checkout>/{{paths.notes}}/`.
- Branch `{{git.branch}}`, initials = lowercased `git config user.name`.
- Git-ignored files for the worktree: `node {{swfBin}} copy-ignored <worktree>` copies {{copyIgnored}}. **Never read, print or open those files** — they hold secrets.
{{#each worktreeSetup}}- Worktree setup: {{.}}
{{/each}}
## Scope

{{^scope.whole}}- **Editable only:** {{scope.editable}}. Everything else is read-only.{{/scope.whole}}{{#scope.whole}}- **Editable:** the whole repository — but keep to the item's scope.{{/scope.whole}}
{{#each scope.rules}}- {{.}}
{{/each}}- **Tests are mandatory** for the item's scope: [tests.md](tests.md).

## Project skills — load only what matches the files you touch

{{#each skills.map}}- {{when}} → `{{use}}`
{{/each}}{{#each skills.notes}}- {{.}}
{{/each}}Don't load a skill "just in case".

## Workspace rules (from step 3 on)

Work only inside the item's worktree: absolute paths for every file op, `git -C <worktree>`, builds and npm commands inside the worktree. Never edit the main checkout or other worktrees (reading is fine).

---

## Single mode

### 1. Context (before touching anything)

- `git fetch {{git.remote}}`. `git worktree list` and `git branch -a --list "*<id>*"` — existing worktree/branch → plan to reuse it and tell me.
- Read the item as in [tracker.md](tracker.md): fields, comments, relations, attachments, design links.
- **Project map first:** `node {{swfBin}} map status`. `fresh` / `stale` → read `<main-checkout>/.swf/map/overview.md` and only the module cards for this item's area (cards of stale modules may be out of date — trust the code there); then open just the files they point to. `missing` → say once that `/swf-map` would make every item cheaper; don't build it here.
- Explore the relevant code in the main checkout (read-only), starting from the map: files likely touched; what the item **creates** and what it **consumes** that doesn't exist on the base yet; out-of-scope dependencies (do they exist on base? is the contract defined?).
- **Track — how much ceremony the item needs:** list the files you expect to touch, put the item's title and AC in `<notes>/<id>.item.txt`, then `node {{swfBin}} track <id> --files <a,b,c> --text-file <notes>/<id>.item.txt` → `quick | standard | full — reasons` (it writes `Track:` into the note's header; no note yet → put that line in the header when you write it). `quick` = a small change: no requirements review, a plan of ≤ 15 lines, no reviewers unless I ask. `standard` = as described here. `full` = new area, entities, integrations or security-sensitive: requirements review, and offer `--review` with `security` too. I can change it in one word.
{{#review.requirements}}- **Requirements review, in parallel — right after the track, unless it is `quick`:** {{#subagents}}launch one `swf-requirements-reviewer` agent in the **background** (prompt — identifiers only: `Items: <id>`, `Repo path: <main checkout>`, `Base ref: {{git.remote}}/{{git.base}}`, `Report file: <notes>/<id>.questions.md`). It reads the item, its parent story, the spec documents and today's code on its own, so carry on meanwhile. `<id>.questions.md` already exists from today and the item hasn't changed since → reuse it instead.{{/subagents}}{{^subagents}}while you read the item and the code below, collect the questions for business analysts as the `task-questions` skill describes (gaps, contradictions, conflicts with today's behavior, untestable AC) and write `<notes>/<id>.questions.md` in its format.{{/subagents}}
{{/review.requirements}}
- Out-of-scope work needed and its contract undefined → stop and tell me exactly what must be provided.
- Write the note now (`Run: task`, `Status: planning`, `Track:`, Context filled) — the only thing created before my confirmation.

### 2. Plan — wait for confirmation

{{#subagents}}**Usage:** if this session runs on plain Opus, suggest once, in one line, `/model opusplan` (Opus plans, Sonnet implements). Don't repeat it.

{{/subagents}}Briefly: ID / title / type / **track** (with its reason) / branch / base / worktree; what changes and the AC in a few lines; approach (likely files); risks and open questions. {{#review.requirements}}**Questions for BA** (from `<id>.questions.md`{{#subagents}} — wait for the reviewer agent if it's still running{{/subagents}}): every blocking one in full, then the count of the others with a one-line gist. Blocking ones exist → I decide: wait for the analysts (note `blocked`, `- <question> — waiting on BA` under Open questions) or go with the defaults the file lists (record them under Decisions & assumptions). Offer the paste-ready block of questions.{{/review.requirements}}{{^review.requirements}}AC vague, contradictory or in conflict with today's behavior → suggest `/task-questions <id>` (questions for the business analysts) before going on.{{/review.requirements}} **Premortem — track `standard` or `full`:** before presenting, assume the item failed a month from now (in review, in production, or for the user) and name the likeliest reason from each lens: architecture / maintainability, security / data, product / UX, what the tests won't catch. Each one gets a mitigation in the plan or an `ASSUMED:` line; show them in ≤ 4 lines.{{#subagents}} Track `full` → instead launch one `swf-premortem` agent (foreground; `Item: <id>. Note: <note>. Report: <notes>/<id>.premortem.md`): its seats argue in two rounds without my framing; take its resolution into the plan.{{/subagents}} **Rollback — track `full`:** one line in the plan, `Rollback: <how to undo it after the merge> — <what can't be undone: migrated data, sent messages, a published API>`. Nothing undoable about it → say so and propose a safer order (a flag, an additive migration first). If the item clearly builds on an unmerged predecessor's branch, suggest basing on it. Ask about anything ambiguous now. Checkpoint with `WAITING:`. Create nothing until I confirm; if I adjust the plan, re-present it.{{#tracker.sync}} After I confirm: tracker sync "plan confirmed" (status + branch).{{/tracker.sync}}

### 3. Worktree

`node {{swfBin}} worktree <id> --slug "<2-4 words>"` (`--base <ref>` when the item builds on another branch) — creates or reuses the branch and the worktree, copies the local config files without printing them, and writes Branch / Worktree / Base / Status into the note. Don't run `git worktree` yourself. Tell me in one line what it did; `0 file(s) copied` into a new worktree → tell me before building, the app may not start without them. Never open, print or diff those files. Then run worktree setup.

{{#subagents}}### 4–6. Build — by the builder agent

Launch one `swf-implementer` (foreground) with:
`Item: <id>. Worktree: <path>. Branch: <branch>. Base: <base>. Brief: <note> (Context and Plan). Note: <note>. Commits allowed: no. Single item — report ≤ 10 lines.`
It does steps 4–6 below (implement, tests, `check`) except the visual check. **Read only its report** — not its diff, not the files; the note and `check` have the rest. It stops with `WAITING: <question>` → ask me, then send my answer to **the same agent** (SendMessage with its ID) so it keeps what it already read. Later fixes (review findings, my changes, a failed visual check) → also to the same agent; a new one only when that isn't possible. Then the visual check (step 6) and step 7 here. Steps 4–6 yourself only when I ask or subagents fail.

{{/subagents}}### 4. Implement

- Load the matching project skills (list above).{{#docs.naming}} Naming: `{{docs.naming}}`.{{/docs.naming}}
- UI work with a design link: read the design **before** writing markup — [visual-check.md](visual-check.md) section A.
- Any web UI: follow [ui-rules.md](ui-rules.md) — shape, spacing, hierarchy, color, product identity. The project's design system and the design win where they say otherwise.
- Keep scope to the item, match surrounding style, no unrelated reformatting.
- An approach that turned out wrong (a hypothesis disproved, a fix `check` rejected) → one line under `Rejected` with the evidence, so the next session doesn't take it again.
- Checkpoint after each finished chunk.

### 5. Tests (mandatory)

Follow [tests.md](tests.md): update affected tests, add tests for new/changed behavior (bug → regression test, and its cause: `node {{swfBin}} origin`, `## Cause` in the note), run them filtered until green{{#checks.test}} (`{{checks.test}}`){{/checks.test}}. Only pure markup/CSS changes may skip, with the reason in the note.

### 6. Verify

{{#checks.build}}- **Checks — by script, not by hand:** `node {{swfBin}} check <id>` runs {{#checks.format}}format, {{/checks.format}}build and the test suite in the item's worktree and prints `PASS` or only the failing lines (full report: `<notes>/<id>.check.md`). Don't run those commands yourself and don't re-read their output. A `PASS — cached` means no code changed since the last green run. Red → fix, run it again. `SAME FAILURE … although the code changed` → don't repeat that kind of fix: change the approach, or stop and tell me what fails. It says `no runnable checks` (or lists some as `not run`) → run those by hand: build `{{checks.build}}`{{#checks.test}}; tests `{{checks.test}}`{{/checks.test}}{{#checks.format}}; format `{{checks.format}}`{{/checks.format}} (quiet, `| tail -n 30`).
{{/checks.build}}{{#each checks.extra}}- {{.}}
{{/each}}- `git -C <worktree> status --short` and `git -C <worktree> diff --stat <base>` — nothing outside the editable scope changed.
- **Edge-case QA — track `full`, or when I ask:** {{#subagents}}launch `swf-qa-edge` (foreground) with `Item, Worktree, Base, Note, Report: <notes>/<id>.qa.md`; read its first line. Failing cases → `Fix: make the failing tests in <notes>/<id>.qa.md pass` to the builder, then `check` again. Show me its manual steps.{{/subagents}}{{^subagents}}a separate pass after the checks: follow the steps of the `swf-qa-edge` agent definition (try to break the change with 3–6 edge-case tests; manual steps for the rest) and write `<notes>/<id>.qa.md`.{{/subagents}} Other tracks: offer it in the summary.
- **Any UI change → visual check in the browser**, [visual-check.md](visual-check.md) section B, plus the "Verification before delivery" checklist of [ui-rules.md](ui-rules.md) (screenshots at 375, 768 and 1440 px; fix, re-shoot, report what was checked and fixed){{#subagents}} — run it in a `swf-visual-check` agent (foreground; prompt with worktree, branch, note, design links, app URL, viewports, screenshot folder `<notes>/<id>-screens/`), so screenshots never enter this session; take its text report{{/subagents}}. Sign-in: `node {{swfBin}} browser-auth` gives the saved sign-in file — restore it before asking me to sign in, save it right after I do, and leave the browser open at the end (these rules win over a project visual-check file that says otherwise). Never start/stop the app yourself; ask me to run it from `<worktree>` — with the exact command from `<main-checkout>/.swf/map/run.md` when it exists — and wait for my "running". App URL: {{#visual.url}}`{{visual.url}}`{{/visual.url}}{{^visual.url}}ask me once{{/visual.url}}; viewports: {{visual.viewports}}.
- Report failures honestly with output. Record results under Verification. `/pr` can't move the note to *review* unless the last `check` is green on the code as it is now.

### 7. Finish

{{#docs.prChecklist}}- Self-check against `{{docs.prChecklist}}` — `/pr` will have to tick it honestly, so fix gaps now.
{{/docs.prChecklist}}- `--review` given → run the reviewers exactly as `/task-review` does (clean-context agents, only identifiers in the prompt; track `full` → findings go through the refuter too), show the report, ask which findings to fix.
- Write `## Review first` in the note ([protocol.md](protocol.md)): hardest to undo, what ran, what's not checked, decisions I should know.
- Summarize: branch, worktree, changed files, contract changes, tests + results, visual check (or "not run" + reason), review result (or "not run — `/task-review` available"), open questions. Checkpoint: `node {{swfBin}} note <id> --step "7 — finish"`, `Lock: free`, Next = `/pr` from the worktree. **Not `done`** — `/pr` sets `review`, the merge sets `done`.
- Propose logical commit(s): {{git.commit}}. **Ask before committing.** Don't push — tell me to run `/pr` from inside the worktree.
- **Before you leave the item** (in review, parked, done): `node {{swfBin}} stop-check <id>` — `doubt — …` → fix the evidence or the status first.
- Don't remove the worktree/branch unless I ask.
- Last lines: `node {{swfBin}} cost <id>` (one line: tokens so far) and a suggestion to `/clear` before the next item — a fresh session is the cheapest start.

---

## M. Multi mode

{{#subagents}}| Role | `subagent_type` | Runs |
|---|---|---|
| Analysis | `swf-analyst` | once, foreground |
| Implementation | `swf-implementer` | one per item, background, ≤ `--max-parallel` at once |
| Visual check | `swf-visual-check` | one at a time, only when I say the app is running |
| Review (only with `--review`) | `swf-reviewer-<role>` | per item, background |

### M1. Analysis — before any worktree

1. `git fetch {{git.remote}}`; check worktrees and branches for these IDs.
2. Launch **one** `swf-analyst`{{#review.requirements}} and, in the same message, one `swf-requirements-reviewer` per item (background, report `<notes>/<id>.questions.md`, identifiers only){{/review.requirements}}. The analyst gets: the IDs, base, design links and notes from `$ARGUMENTS`, brief path `<notes>/<id>.brief.md`. It writes one brief per item and returns ≤ 60 lines: per item one line (ID, type, title, UI y/n, design y/n, size S/M/L), dependencies with reasons, soft overlaps with shared files, blockers and questions.
3. Items entirely outside the editable scope → exclude them and tell me.
4. Present the plan and **wait for confirmation**:
   - table: ID / title / type / branch / base / wave / depends on / overlaps with;
   - waves: wave 1 = no hard predecessors; at most `--max-parallel` agents at once, the rest queue;
   - base: independent → `{{git.remote}}/{{git.base}}`; hard-dependent → predecessor's branch (several → base on one, merge the others);
   - one agent per item, but **merge** items into one agent when they touch the same files and nothing separates them (another owner or permission, output that can really run in parallel, a prerequisite, an independent review) — a list of IDs is not by itself a reason for several agents;
   - soft overlaps: per pair, parallel with coordination or serialize;
{{#review.requirements}}   - per item: blocking questions for BA in full (others as a count) — propose holding items with blocking questions out of the first wave;
{{/review.requirements}}   - ask: **may agents make local commits in their branches?** (never push). Without it, dependents get the predecessor's diff as a patch.

### M2. Setup (current wave only)

Per item: `node {{swfBin}} worktree <id> --slug … [--base <predecessor branch>]` and worktree setup exactly as in step 3 of single mode (report copied-file counts per item). Write `<notes>/plan.md` (confirmed plan, graph, per-item status — your source of truth after compaction) and a note per item (`Run: multi`).

### M3. Implementation agents

Launch up to `--max-parallel` `swf-implementer` agents in one message (background). Prompt per item, short:
`Item: <id>. Worktree: <path>. Branch: <branch>. Base: <base>. Brief: <notes>/<id>.brief.md. Note: <notes>/<id>.md. Commits allowed: yes|no.` plus what I said about this item, and for dependents: `Predecessors: <id>@<branch> — read <notes>/<pred>.md first.`; for soft overlaps: `Shared files with <other-id>: <files> — read <notes>/<other-id>.md before editing them.`
The agent's own rules (scope, tests, skills, checkpoints, report ≤ 25 lines) are in its definition — don't repeat them.

### M4. Orchestrate

- **An implementer finishes:** read its report (not the note), update `plan.md` and the item's note header (`node {{swfBin}} note <id> --status in-progress --step "<n — name>"` — the dashboard reads notes, not `plan.md`), tell me in 1–2 lines. Check `status --short` and `diff --stat <base>` — files outside scope → send it back via `SendMessage`.
- **Visual check — only when I say the app is running** for an item. Launch `swf-visual-check` (foreground) with worktree, branch, brief, note, design links, app URL and viewports from step 6, screenshot folder `<notes>/<id>-screens/`. `NEEDS_USER: <what>` → ask me, wait, resume it with `SendMessage`. Discrepancies → send to that implementer; when fixed, ask me to restart the app, re-check with a fresh agent given the previous list.
- **Review (only with `--review`):** `swf-reviewer-<role>` per chosen role, background, prompt with identifiers only (item, worktree, branch, base, `PR: none`, report file `<notes>/<id>.review-<role>.md`, test classes run). Show me Blocker/Major findings.
- Start dependents only after the predecessor is done (and its review has no open Blocker, or I say go). Failed/blocked → ask before starting dependents.
- Parallel items with shared files: `git merge-tree --write-tree <a> <b>`; report conflicts.
- End of each wave: `plan.md` current, then tell me it's a good moment to `/compact`.

### M5. Final summary

Per item: status, branch, worktree, base, commits (or "uncommitted"), tests + results, visual check, review (or "not run"), open questions. Then PR order: stacked → `/pr --target <pred-branch>` (or after the predecessor merges); independent → base. Run `/pr` from inside each worktree.
{{/subagents}}{{^subagents}}Not available in this tool: run the items one by one in single mode, in dependency order (an item that consumes another's contracts goes after it, based on its branch).
{{/subagents}}
## Resuming

The limit may stop any step. Another session or tool continues with `/task-continue <id>` (or "continue with task <id>").
