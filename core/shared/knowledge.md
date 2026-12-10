## Project knowledge — read only what the item needs, never edit
{{#knowledge.bmad}}
**This project plans with BMAD.** Its artifacts (PRD, architecture, epics, story files) are the spec documents below; they are written by the team with BMAD and are **read-only** here:
never edit, move or regenerate anything in them or in `_bmad/` / `.bmad-*`, never run BMAD workflows or agents, and don't load BMAD skills or commands for implementation work.
{{/knowledge.bmad}}{{#knowledge.docs}}
**Spec documents** (requirements, PRD, architecture, epics, story files) in {{knowledge.docs}} — **read-only** for software-factory: never edit, move or regenerate anything there.

**The tracker is the source of truth.** Branches often carry outdated copies of these documents, so they are supporting context only. Priority:
**tracker item → its parent (+ their comments) → docs on `{{git.remote}}/{{git.base}}` → docs in the local branch (last resort, flagged "may be stale").**

1. After `git fetch {{git.remote}}`, find the document **on the remote base**, not in the working branch:
   `git grep -lw <id> {{git.remote}}/{{git.base}} -- <paths>` for the parent ID (and the item ID) or the feature name, then `git show {{git.remote}}/{{git.base}}:<file>`.
   Not tracked in git → search the local files instead (`grep -rlw --include=*.md <id> <paths>`; PowerShell: `Select-String`) and mark them "local, may be stale".
2. Read the matching story/spec: AC, tasks, notes, references. Several matches → the one whose title matches the tracker item.
3. Follow its references into PRD / architecture / epic **by section only** (find the heading, read that range — never whole documents), from the same source.
4. Note's Context: which source and file were used; **AC from the tracker** (numbered); from the docs only what the tracker doesn't say (technical notes, contracts, edge cases), each marked `(docs)`.
5. **Differences:** tracker and docs disagree → follow the tracker; list each difference in one line under "Decisions & assumptions" (`docs say X, tracker says Y → tracker`) and show them in the plan.
   A detail that exists only in the docs and changes behavior or a contract (API, DTO, data) → use it but call it out in the plan as "docs-only, may be outdated" (`/swf-run`: note it in the draft PR; park only if it contradicts tracker comments or looks out of date).
   No document found → one line in the note ("no spec document for <id>") and continue with the tracker.
{{/knowledge.docs}}{{^knowledge.docs}}No spec-document folders configured (`knowledge.docs`): the tracker item, its comments and the code are the context.
{{/knowledge.docs}}
