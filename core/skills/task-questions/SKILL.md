---
name: task-questions
description: Review the requirements of one or more {{tracker.label}} items (task, story or epic) against the spec documents and the current code, and prepare questions for business analysts — blocking ones, ones to clarify, and assumptions to confirm. Use for /task-questions, "questions for the BA", "what should we ask the analysts about <id>", or when a plan has unclear acceptance criteria.
argument-hint: <id> [<id> ...] [focus]
---

Requirements review for: **$ARGUMENTS**

{{#review.requirements}}`/task` and the autonomous run already do this at their analysis step; use this skill on its own for stories or epics before anyone takes them, or to refresh the questions after the requirements changed.
{{/review.requirements}}
**Language:** replies in {{language.replies}}; the questions themselves in {{language.announce}} (they go to business analysts).

Report file per item: `<main-checkout>/{{paths.notes}}/<id>.questions.md` (main checkout = parent of `git rev-parse --path-format=absolute --git-common-dir`). Base: `{{git.remote}}/{{git.base}}` after `git fetch {{git.remote}}`.

## 1. Review

{{#subagents}}Launch one `swf-requirements-reviewer` agent per item, all in **one message** (parallel, foreground). Prompt — only identifiers, no opinion of yours:

```
Items: <id>
Repo path: <main checkout>
Base ref: {{git.remote}}/{{git.base}}
Report file: <report file>
<focus from $ARGUMENTS, if any>
```
{{/subagents}}{{^subagents}}Follow the steps of `.claude/agents/swf-requirements-reviewer.md` if it exists; otherwise: read the item as [tracker.md](tracker.md) says (with its project-knowledge section), read on the base the code the item would change, and write the report file in this format — sections Blocking / To clarify / Assumptions to confirm / For the dev team, each question in business terms with Context, Why it matters and Options.
{{/subagents}}
## 2. Show and act

- Show the report's questions as they are (not the dev section unless I ask), numbered as in the file. Say how many are blocking.
- Ask what to do, all optional:
  1. a block ready to paste to the analysts — the questions only, in one code block;
  2. post them as a comment on the item in {{tracker.label}} ([tracker.md](tracker.md)) — only after I approve the exact text;
  3. the item has a progress note → add the blocking ones to its `Open questions / blockers` as `- <question> — waiting on BA`, and set `node {{swfBin}} note <id> --status blocked` if work can't go on.
- When answers come back (I paste them): write them into the report under each question (`Answer: …`), and into the note's `Decisions & assumptions` if a note exists.
