---
name: pr
description: Push the current work-item branch and open a pull request in {{vcs.label}} (target auto-detected or passed){{#tracker.sync}}, update the tracker item{{/tracker.sync}}{{#announce.enabled}}, then give the team announcement{{/announce.enabled}} — all in one final reply. Use for /pr and whenever the user asks to open, create or publish a PR for the current work, so that every PR gets the same ending.
argument-hint: "[--target <branch>] [--draft] [extra notes for the description]"
---

Create a pull request for the current branch. Arguments: **$ARGUMENTS**

**Language:** replies and all PR content (title, description, commit messages) in {{language.content}}; the team announcement in {{language.announce}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

## Context (no need to ask)

- Work items: [tracker.md](tracker.md). Pull requests: [vcs.md](vcs.md). Project-specific PR rules: [pr-rules.md](pr-rules.md).
- Branch `{{git.branch}}` → the work item ID is the part after the slash, up to the description.
- Title: `{{pr.title}}`. Default target: `{{pr.defaultTarget}}`. The base is integrated by **{{git.integrate}}**.

## 1. Preconditions

- Don't run on a shared base branch (`{{pr.defaultTarget}}`, `main`, `release/*`). No ID in the branch name → ask.
- **Target:** `--target` (verify it exists on `{{git.remote}}`). Otherwise infer: if the branch was created from another task branch (stacked work) or a `release/*`/feature branch, that's the target — find remote branches whose tip is an ancestor of HEAD and closest to it (`git merge-base --is-ancestor`, `git rev-list --count <candidate>..HEAD`). Not obvious → ask. Always show the target in the confirmation.
- `node {{swfBin}} reconcile <id>` first: commits pushed by someone else → pull them; pushed branch without a PR in the note → the check below matters.
- Active PR for this branch already exists ([vcs.md](vcs.md)) → give me the link and ask whether to just push / update the description.
- Uncommitted changes → propose commits ({{git.commit}}), **ask before committing**.
- `git fetch {{git.remote}}`; behind `{{git.remote}}/<target>` → ask whether to {{git.integrate}} it in; resolve conflicts carefully and show what was resolved.

## 2. Sanity check

- **Review:** `node {{swfBin}} review <id>` — `none` → offer `/task-review` (code review only, unless I ask for more); `stale` → the code changed after the review: say which roles, offer a re-review of the changes; `current` → fine.
- **Tests:** the diff must include added/updated tests for the changed behavior ([tests.md](tests.md)); none and not pure markup/CSS → stop and offer to write them. Run the touched test classes plus those covering the changed code — all green before pushing.
{{#checks.build}}- **Checks:** `node {{swfBin}} check <id>` (build{{#checks.format}}, format{{/checks.format}}, test suite) — `PASS` (or `PASS — cached`: nothing changed since the last green run) before pushing; red → stop and show the failing lines. Checks it reports as not runnable → run them by hand: build `{{checks.build}}`{{#checks.format}}; format `{{checks.format}}`{{/checks.format}}.
{{/checks.build}}{{#each checks.extra}}- {{.}}
{{/each}}- Scan `git diff {{git.remote}}/<target>...HEAD` for leftovers: {{leftovers}}, accidental files (git-ignored config, personal skills). {{^scope.whole}}Files outside {{scope.editable}} → stop and tell me.{{/scope.whole}}

## 3. Draft

- Read the work item for title and acceptance criteria.
- Title: `{{pr.title}}`.
{{#pr.template}}- **Description = the PR template, filled in.** Read `{{pr.template}}` fresh every run. Keep every heading, item and link of the template in order.{{#docs.prChecklist}} Its checklist is explained in `{{docs.prChecklist}}` — read that too.{{/docs.prChecklist}}
{{/pr.template}}{{^pr.template}}- Description: what and why (1–3 sentences), grouped bullets of the main changes, short "How to test" tied to the AC, tests added/updated.
{{/pr.template}}- **From the note:** a `Rollback:` line in the plan → the description says how to undo the change; a `## Cause` → one line on what caused the bug (the change, not the person).
- **Failures stay visible:** `<id>.check.md` says `Recovered after …` or `FLAKY` → the description names the earlier failures (its History) and what fixed them; flaky → say it passed on a re-run without a code change. A green retry is not an explanation.
- Fill it following [pr-rules.md](pr-rules.md). Tick a checklist item only when it's really verified; not applicable → leave unticked and append ` — N/A: <reason>`; applies but not satisfied → don't tick, stop and tell me before creating.
{{#pr.noAiMention}}- No mention of AI/Claude/agents, no "Generated with" footer.
{{/pr.noAiMention}}- Show: source → **target**, title, the filled description, draft or not (`--draft`), checklist items left unticked and why. Ask for confirmation.

## 4. Create

- `git push -u {{git.remote}} <branch>`.
- Create the PR ([vcs.md](vcs.md)): source `<branch>`, target `<target>`, the work item linked as vcs.md says, draft as agreed. No reviewers / auto-complete / merge unless I ask.{{#tracker.sync}}
- Tracker sync "PR created" ([tracker.md](tracker.md)): status + PR link, and a 1–3 line summary comment.{{/tracker.sync}}
- Note: `node {{swfBin}} note <id> --status review --pr <PR link>` (**not** `done` — the board closes it when the PR merges). It refuses while the last `check` isn't green on the pushed code: run `check` and fix, never `--force` unless I say so. The branch carries several items (a multi run, `plan.md`) → the same for each item's note, and mark them in review in `plan.md`.

## 5. The final reply — one message, every part, without being asked

Don't end the turn after the PR link. The same reply contains, in this order:

1. The PR link (one per PR).
{{#announce.enabled}}2. **Team announcement** — alone in its own code block, nothing else inside (I copy it as is). Needs no confirmation:

```
{{announce.header}}

REF: <PR link>

DESC: <one sentence in {{language.announce}}>
```

   `DESC` is exactly one sentence in {{language.announce}}, in business terms — what changes for the user/feature, no file or class names.{{#each announce.rules}} {{.}}{{/each}} Several PRs → one block per PR.
{{/announce.enabled}}Check before sending: PR link, note in review{{#announce.enabled}}, announcement block present{{/announce.enabled}}. Missing → add it now, not in a later message.
