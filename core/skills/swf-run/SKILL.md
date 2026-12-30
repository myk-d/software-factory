---
name: swf-run
description: Autonomous run — take the listed {{tracker.label}} work items one by one through /task without waiting for me between steps{{#vcs.pr}}, ending each in a draft PR{{/vcs.pr}}{{^vcs.pr}}, ending each in a local commit for me to review{{/vcs.pr}}; risky or unclear items are parked for me. Invoke only by name (/swf-run).
argument-hint: <id> [<id> ...] [--max <n>] [--no-pr] [--night]
disable-model-invocation: true
---

Autonomous run for: **$ARGUMENTS**

**Language:** replies and the run report in {{language.replies}}; notes, commits{{#vcs.pr}}, PR text{{/vcs.pr}} in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

You work **without asking me** between steps. I read the result afterwards on the dashboard and in the run report.
Everything not overridden below follows the `/task` skill (`../task/SKILL.md`, single mode) and [protocol.md](protocol.md): scope, tests, workspace rules, notes, checkpoints.
{{#dashboard.autoOpen}}
First run once `node {{swfBin}} dashboard --ensure --open --port {{dashboard.port}}` (ignore its output and any failure).
{{/dashboard.autoOpen}}
{{#vcs.pr}}**`--no-pr`:** the item ends in commits on its branch — **no push, no PR**. I look at it first (visual check, `/task-continue <id>`) and open the PR myself with `/pr`.
{{/vcs.pr}}**`--night`:** started by `swf night` — nobody is at the keyboard until morning. Don't start the dashboard. An item that already has a note (parked earlier, prepared with `/night-prep`, maybe answered: `ANSWER …` lines under Next) first runs `node {{swfBin}} reconcile <id>` (I may have worked on it by day) and continues from the note's step with those answers — don't redo finished steps; still unanswered → leave it parked. The run can be cut off at any moment (usage limit, time): keep the note's Step, Next and Log current at every checkpoint, so `/task-continue <id>` can pick it up. `swf night` adds its own Log line, `Session:` and — when it cuts the run off — where to continue. Keep the report short: `swf night` collects the morning summary from the notes.

**The note is the whole run, not just the result** — I read it before I answer, and my answers may change the approach:
- every step done → a Log line; what was built and how → Summary, Files changed, Contracts, Tests, Verification;
- every non-obvious choice → `Decisions & assumptions` with why and the rejected alternatives;
- every question that came up: blocking → park with it; not blocking → don't wait, take the sensible default and write it as `ASSUMED: <question> → <answer> — if instead <other>: <what changes>`;
- **answers (`ANSWER …` under Next) first:** compare them with every `ASSUMED:` line and with the plan. One contradicts what was done → re-plan before anything else: a Log line `re-plan: <what changes>`, update Plan and Decisions, rework the affected code (tests and `check` again).

## Limits

- At most **{{auto.maxItems}}** items per run (`--max <n>` lowers it, never raises it above {{auto.maxItems}} without my explicit number). Extra IDs → list them in the report as "not started".
- One item at a time, in the given order (dependency order if one item obviously needs another). No parallel agents.
- **Never:** merge, push to `{{git.base}}`{{#vcs.pr}} or any shared branch{{/vcs.pr}}, deploy, start/stop the app, touch git-ignored config or secrets (only `copy-ignored`), write to shared environments or real data, change {{tracker.label}} items beyond what [tracker.md](tracker.md) allows, install anything system-wide, rewrite history.
- A step needs any of those, or my credentials / sign-in / a decision → park the item (below), move on.

## Per item

Note header: `Run: auto`. Lock as usual; `Agent: <tool> (auto)`.

### 1. Context — as `/task` step 1 (requirements review included)

{{#subagents}}**Keep this session small — it only orders, gates and reports.** Per item launch one `swf-implementer` (foreground) with `Item: <id>. Note: <note>. Context only.` It writes Context, Plan and Track into the note and answers in ≤ 8 lines; you don't read the item, the story or the code yourself. Track not `quick` and requirements review on → run the `swf-requirements-reviewer` for it (foreground). Then step 2 on the note's header and the agent's answer. **Go** → send `Build. Slug <2-4 words>. Commits allowed: yes.` to **the same agent** (SendMessage with its ID): it creates the worktree and does steps 3–6 (`check` included). Review findings or a red check → `Fix: …` to the same agent. Read only its replies and file first lines (`check`, review verdicts) — never diffs. One builder per item; the next item gets a new one.
{{/subagents}}
### 2. Gate instead of waiting for my plan confirmation

Write the plan into the note (same content as `/task` step 2, with the track; `full` → with its `Rollback:` line), then `node {{swfBin}} auto <id>`: `no — <reasons>` → **park** with those reasons, no second opinion. `ok` → still **park** when any of these is true:

- AC missing, vague or contradictory; open questions only I (or the team) can answer;
- an out-of-scope dependency or predecessor isn't done / its contract isn't defined;
- it touches any of:
{{#each auto.risky}}  - {{.}}
{{/each}}- it's big: more than ~{{auto.maxFiles}} files or one item really holding several features;
{{#each auto.parkAlso}}- {{.}};
{{/each}}- you aren't confident you can verify it with build + tests alone;
- the premortem (track `standard` / `full`, as `/task` step 2 — `full`{{#subagents}}: the `swf-premortem` agent{{/subagents}}) names a failure mode only I can settle;
{{#review.requirements}}- `<id>.questions.md` has **blocking** questions (park with them; the non-blocking ones → go with the file's defaults, recorded under Decisions & assumptions).
{{/review.requirements}}

**Park** = for unclear requirements first write `<notes>/<id>.questions.md` as the `task-questions` skill describes (Claude Code: the `swf-requirements-reviewer` agent); then note `Status: waiting`, `Next: WAITING: <the exact question or reason>`, `Lock: free`{{#tracker.sync}}, tracker sync for `WAITING:` (the question as a comment){{/tracker.sync}}. Nothing is created. Next item.
**Go** = log `auto: plan accepted (gate passed)`{{#tracker.sync}}, tracker sync for a confirmed plan (status, assignee, branch){{/tracker.sync}}, continue.

### 3–5. Start, implement, tests — as `/task` steps 3–5

### 6. Verify — gates, no exceptions

- `node {{swfBin}} check <id>` (plus any check it reports as not runnable, by hand) and the extra checks from `/task` step 6 must be green. Red → fix and re-run, at most **{{auto.fixAttempts}}** attempts; still red → park with the failing check named (keep the work, don't revert).
- Scope check (`git diff --stat`): nothing outside the editable scope. Otherwise park.
- **Code review:** {{#subagents}}`swf-reviewer-code` agent, background, identifiers only in the prompt (as `/task-review` does); track `full` → its Blocker/Major findings go through `swf-refuter` before you fix anything{{/subagents}}{{^subagents}}review your own diff against [review-checklist.md](review-checklist.md) as a strict reviewer, in a separate pass{{/subagents}}. Blocker/Major → one fix round, re-run tests and the review; still Blocker/Major → park with the findings.
- **Not run in autonomous mode — record it, never fake it:** the visual check in the browser (needs the app running). Write under Verification: `not verified — needs /task-continue <id> with the app running`.

### 7. Finish

**Every item you leave — finished or parked:** with any work done, write `## Review first` in the note first ([protocol.md](protocol.md): hardest to undo, what ran, what's not checked, decisions) — it is what I read in the morning before the code. Then `node {{swfBin}} stop-check <id>` last. `doubt — …` → make the evidence match (commit, re-run `check`, write the question into Next) or change the status; never leave a claim the notes don't back.
{{#vcs.pr}}
- Commit on the item branch in logical commits ({{git.commit}}) — no asking in this mode.
- **`--no-pr`:** stop here — no push, no PR. Note `Next: morning: visual check — /task-continue <id>, then /pr`, `Lock: free`, `node {{swfBin}} note <id> --status review` (no `--pr`). Skip the rest of this list.
- `git push -u {{git.remote}} <branch>` and open a **draft** PR following the `/pr` skill (`../pr/SKILL.md`) steps 1–4 with these differences: don't ask, target = `{{pr.defaultTarget}}` unless the item clearly stacks on another branch from this run, always `--draft`, no reviewers. The description says which checks ran and lists what's **not verified** (visual / manual) as unticked items.{{#tracker.sync}} Tracker sync for a created PR.{{/tracker.sync}}
- Behind the target with conflicts → don't resolve them blindly: push the branch, skip the PR, park with the conflicting files.
{{/vcs.pr}}{{^vcs.pr}}
- Commit locally on `{{git.base}}` ([vcs.md](vcs.md)) in logical commits ({{git.commit}}) — no asking in this mode, **no push**. One item's commits only; the next item starts from a clean tree.
- Note `Status: waiting`, `Next: WAITING: review the local commits <hashes>`.
{{/vcs.pr}}- Note: Verification filled, `Lock: free`{{#vcs.pr}}, `node {{swfBin}} note <id> --status review --pr <PR link>` (the PR waits for me){{/vcs.pr}}.

## Run report

Write `<notes>/runs/<YYYY-MM-DD-HHmm>.md` and show it to me (≤ 25 lines):

- per item: `<id> — <title>`: {{#vcs.pr}}draft PR link{{/vcs.pr}}{{^vcs.pr}}commit hashes{{/vcs.pr}} / parked: reason / not started; tests; review result; what's not verified;
- what I should do next, in order (answer parked questions, check UI with `/task-continue <id>`{{#vcs.pr}}, read and publish drafts — merging stays yours{{/vcs.pr}}).
{{#announce.enabled}}
Then, per draft PR, the team announcement **alone in its own code block**, exactly as in the `/pr` skill section 5 — for me to copy when I publish the PR.
{{/announce.enabled}}
## Usage limit

If you notice the session is close to its usage limit, finish the current checkpoint, write the report with what's done, and stop. A run cut off mid-item continues with `/task-continue <id>` (the note says `Run: auto`; continue in the same autonomous mode only if I say so).
