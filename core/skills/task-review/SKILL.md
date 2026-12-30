---
name: task-review
description: Independent review of a work item's branch in clean-context reviewer agents. Code review by default; security, ui and design reviewers run only when asked. Invoke only by name (/task-review).
argument-hint: "[work-item-id] [--only code,security,ui,design] [--refute] [--base <ref>] [--path <worktree>] [--pr <pr-id>] [focus]"
disable-model-invocation: true
---

Independent review. Arguments: **$ARGUMENTS**

**Language:** replies and notes on findings in {{language.replies}}; anything posted to the PR (only on my request) in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

The point is a **clean, unbiased context**. Here you only resolve identifiers — don't read the diff or the item yourself and don't pass your opinion of the change into the prompt.

## Reviewers

| Role | Agent | Looks at | Runs |
|---|---|---|---|
| `code` | `swf-reviewer-code` | correctness, AC coverage, scope, tests, project checklist | default ({{review.default}}) |
| `security` | `swf-reviewer-security` | authz, input handling, secrets, injection, data exposure | only with `--only security` |
| `ui` | `swf-reviewer-ui` | UX states, accessibility, responsiveness, consistency with existing screens | only with `--only ui` |
| `design` | `swf-reviewer-design` | fidelity to the linked design (layout, spacing, tokens, typography) | only with `--only design` |

Never add a role I didn't ask for. If the diff clearly touches auth or UI and I didn't ask for that role, mention once at the end that it is available.

## 1. Resolve identifiers (cheap, no analysis)

- **Repo path:** `--path`, else `git rev-parse --show-toplevel` (works inside a worktree).
- **Branch:** `git -C <path> branch --show-current`.
- **Item ID:** argument, else the number in the branch name. None → ask.
- **Base:** `--base`; else the active PR's target (see [vcs.md](vcs.md)); else the closest of `{{git.remote}}/{{git.base}}` and remote branches whose tip is an ancestor of HEAD (stacked work). `git -C <path> fetch {{git.remote}}` first.
- **PR ID:** `--pr` or found above (optional).
- **Report files:** `<main-checkout>/{{paths.notes}}/<id>.review-<role>.md`.

## 2. Launch

{{#subagents}}All chosen reviewers in **one message** (parallel), `run_in_background: false`. Prompt per reviewer — **only**:

```
Review work item <id>.
Repo path: <absolute path>
Branch: <branch>
Base ref: <base>
PR: <pr-id or "none">
Report file: <report file for this role>
<tests the author ran, if known>
<extra focus from $ARGUMENTS, if any>
```
{{/subagents}}{{^subagents}}This agent has no software-factory reviewer agents. Tell me so, and offer to review in this session following `.claude/agents/swf-reviewer-<role>.md` if it exists — the context will not be clean.
{{/subagents}}
## 3. Present and act

- First `node {{swfBin}} review <id> stamp` — it ties the reports to the code they reviewed, so `/pr` can tell when the code changed afterwards.

- **Refute — the note's `Track: full`, or `--refute`:** {{#subagents}}launch one `swf-refuter` (foreground) with `Item, Repo path, Branch, Base ref` and the report files. It tries to disprove every Blocker / Major finding by running the code and marks each `CONFIRMED — <what it ran>` or `REFUTED — <evidence>` in the report files. Show the confirmed ones as findings and the refuted ones one line each — never drop them silently. It costs a second agent: other tracks only on `--refute`.{{/subagents}}{{^subagents}}no refuter agent in this tool — for each Blocker / Major, try to disprove it yourself by running the code before proposing a fix.{{/subagents}}
- Show each report as is (don't soften or drop findings). Disagree with one → add your note under it, marked as yours.
- A confirmed Blocker / Major that is a class of mistake, not a slip → `node {{swfBin}} lesson "<class>" --item <id>`; a repeat → propose a check ([protocol](../task/protocol.md)).
- Ask which to fix (default: all Blocker/Major). Apply agreed fixes in the repo path following the project skills; build and run related tests.
- Propose commits: {{git.commit}}. **Ask before committing.**
- Don't post to the PR unless I ask; if I do, show the comments first.
