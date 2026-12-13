---
name: pr-comments
description: Go through unresolved reviewer comments on a {{vcs.label}} PR — triage, apply agreed fixes, draft and post replies. Invoke only by name (/pr-comments).
argument-hint: "[pr-id]"
disable-model-invocation: true
---

Handle review comments on a pull request. Arguments: **$ARGUMENTS**

**Language:** replies (triage table, explanations) and all content (thread replies, commit messages) in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

PR tools: [vcs.md](vcs.md). Work items: [tracker.md](tracker.md). Tests: [tests.md](tests.md). Design and visual check: [visual-check.md](visual-check.md).

## 1. Find the PR

- PR ID passed → use it; otherwise the active PR for the current branch.
- I must be on the PR's source branch (or its worktree). `git fetch`; behind origin → ask before pulling; dirty tree → tell me.

## 2. Collect

- PR threads: keep **Active / Pending**; skip system threads (votes, policies, ref updates, work item links) and my own comments without replies.
- All comments of each kept thread — follow-ups may change the ask.
- File threads: read the current code around the location; lines may have shifted — locate by content.

## 3. Triage — show me before changing anything

Numbered table: thread / file:line / reviewer / ask / assessment / proposed action, each one of:
- **Fix** — valid and clear; the exact change.
- **Question** — draft an answer.
- **Discuss** — I think it's wrong or out of scope; why, plus a polite reply.
- **Out of scope** — belongs outside {{#scope.whole}}this item or this repository{{/scope.whole}}{{^scope.whole}}{{scope.editable}}{{/scope.whole}}; draft a reply saying what has to change there.
- **Already done** — point to the code.

Be honest both ways: don't accept a comment because a reviewer wrote it, don't dismiss a correct one. Ask which to apply (default: all "Fix").

## 4. Apply

{{#subagents}}- **The fixes go to a builder** so this session stays small: one `swf-implementer` (foreground) with `Item: <id>. Worktree: <path>. Branch: <branch>. Base: <target>. Note: <note>. Commits allowed: no. Fix: <numbered agreed fixes — thread, file:line, the exact change>.` It applies them with tests and runs `check`; read only its report (≤ 10 lines), then `git -C <worktree> diff --stat`. More fixes later → to the same agent (SendMessage). Do it yourself only when subagents fail.
{{/subagents}}- Agreed fixes, each scoped to its comment, following the project skills.{{#each scope.rules}} {{.}}{{/each}}
- **Tests for every behavior-changing fix** ([tests.md](tests.md)); comments asking for tests count as "Fix". Run affected test classes until green.
{{#checks.build}}- Checks: `node {{swfBin}} check <id>` — `PASS` before proposing commits (checks it reports as not runnable → by hand: build `{{checks.build}}`{{#checks.format}}, format `{{checks.format}}`{{/checks.format}}).
{{/checks.build}}{{#each checks.extra}}- {{.}}
{{/each}}- UI-affecting fixes: check the design if referenced, then the visual check of the affected screen ([visual-check.md](visual-check.md)).
- Propose commit(s): {{git.commit}}. **Ask before committing and before pushing.**

## 5. Reply (only after confirmation)

- Show all reply drafts together — short, concrete, saying what changed. Never mention AI.
- After I confirm, post the replies. Change thread status (e.g. `Fixed`) only if I say so; by default the reviewer resolves.
