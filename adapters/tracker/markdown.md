# Tracker: markdown tasks in the repository

No external tracker: tasks are markdown files in `{{#tracker.dir}}{{tracker.dir}}{{/tracker.dir}}{{^tracker.dir}}tasks{{/tracker.dir}}/` of the repository, committed like code.
Item ID = the file's ID (`{{#tracker.prefix}}{{tracker.prefix}}{{/tracker.prefix}}{{^tracker.prefix}}T{{/tracker.prefix}}-12` → `{{#tracker.dir}}{{tracker.dir}}{{/tracker.dir}}{{^tracker.dir}}tasks{{/tracker.dir}}/{{#tracker.prefix}}{{tracker.prefix}}{{/tracker.prefix}}{{^tracker.prefix}}T{{/tracker.prefix}}-12-<slug>.md`).

## Task file

```markdown
# T-12 — <title>
Status: todo | in-progress | in-review | done   Type: feature | bug | chore   Parent: <id or —>   Depends on: <ids or —>

## Description
## Acceptance criteria
1. …
## Notes
(decisions, links, design links)
```

## Reading a task

Find it with `ls <dir> | grep -i '^<id>-'` (exactly one match; none → tell me and offer to file it). Read it whole (they are short), then its parent and `Depends on` tasks' headers.
A dependency that isn't `done` → tell me. **Siblings** = other tasks with the same `Parent:` (headers only, `grep -l "Parent: <parent>"`).
Read the task file **on `{{git.remote}}/{{git.base}}`** (`git show {{git.remote}}/{{git.base}}:<file>`) when it exists there — the base is the source of truth.

{{> shared/knowledge}}
## Status sync
{{#tracker.sync}}
The `Status:` line of the task file, changed **in the item's branch** (so it merges with the code):

| When | Change |
|---|---|
| I confirmed the plan (step 2 → 3) | `Status: in-progress` |
{{#vcs.pr}}| the PR is created | `Status: in-review` (commit it with the work before the PR) |
| merged | `Status: done` lands with the merge if you set it in the last commit — ask me once whether to |
{{/vcs.pr}}{{^vcs.pr}}| committed | `Status: done` |
{{/vcs.pr}}
{{/tracker.sync}}{{^tracker.sync}}
None — I keep the `Status:` lines myself (`tracker.sync: true` lets the agent change them in the item's branch).
{{/tracker.sync}}
## Filing new items

When I ask: next free ID (`ls <dir>`, highest number + 1), write the file in the format above from what I said, show it, and commit it only when I say so.
