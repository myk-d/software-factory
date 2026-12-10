# Tracker: Azure DevOps

Organization `{{tracker.org}}`, project `{{tracker.project}}`. Item ID = the number after the slash in the branch name.

## Tools

| Action | Claude Code (ADO MCP) | Other agents / CLI |
|---|---|---|
| read work item | `mcp__azure-devops__wit_work_item` `action: get`, `expand: All` | the same ADO MCP action, or `az boards work-item show --id <id> --expand all` |
| item comments | `mcp__azure-devops__wit_work_item` `action: list_comments` | ADO MCP equivalent, or the REST `comments` route via `az devops invoke` |
| several items (siblings) | the ADO MCP batch read if it has one, otherwise `action: get` per sibling — either way only `System.Id, System.WorkItemType, System.Title, System.State, System.AssignedTo` | `az boards query --wiql "SELECT [System.Id],[System.Title],[System.State],[System.AssignedTo] FROM WorkItemLinks WHERE [Source].[System.Id] = <story> AND [System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward' MODE (MustContain)"` |

Always pass `project: "{{tracker.project}}"`.

## Reading a work item

Fields worth reading: {{#tracker.fields}}{{tracker.fields}}{{/tracker.fields}}{{^tracker.fields}}`System.Title`, `System.WorkItemType`, `System.State`, `System.Description`, `Microsoft.VSTS.Common.AcceptanceCriteria`, `Microsoft.VSTS.TCM.ReproSteps` (bugs), `System.Tags`, `System.Parent`{{/tracker.fields}}.
{{#tracker.fieldNotes}}{{tracker.fieldNotes}}
{{/tracker.fieldNotes}}
Then: comments (decisions are often made there); relations — parent story (description, AC, technical analysis, comments),
Predecessor/Successor, Related, linked PRs/commits. A predecessor that is not Done/merged → tell the user. Open attached images.
Collect every design link from the user's message, the item and the story.

**Sibling items** (the story's other children), cheaply: one batch read of their ID, type, title, state, assigned to — no descriptions.
Open one in full (description, AC, comments) only when it matters for this item: it builds or consumes something this item needs
(API, DTO, component, resource keys), it looks like it covers part of this item's AC, or this item's text refers to it.
In the note's Context: a short "Siblings" list (`#id title — state, assignee`) and, for the ones you opened, the agreed contract or the
overlap in one line each. Overlap or an unfinished dependency → raise it in the plan.

{{> shared/knowledge}}{{#knowledge.wiki}}
**ADO Wiki** (ADO MCP wiki tools; read-only, never create or edit pages): open pages linked from the item, the parent or the spec document;
search the wiki by the story title/feature name only when the AC refer to something defined elsewhere (business rules, glossary, integrations).
At most ~3 pages, only the relevant sections; record page titles + one line each under Context.
{{/knowledge.wiki}}
## Status sync
{{#tracker.sync}}
Keep the item in step with the work — one call each (`mcp__azure-devops__wit_work_item` `action: update` / `add_comment`, or `az boards work-item update`), no extra reads:

| When | Call |
|---|---|
| I confirmed the plan (step 2 → 3) | State → {{#tracker.states.active}}`{{tracker.states.active}}`{{/tracker.states.active}}{{^tracker.states.active}}`Active`{{/tracker.states.active}}, Assigned To → me (only if empty) |
| you wait for me on a question (`WAITING:` in the note) | comment with the same `WAITING: …` text |
{{#vcs.pr}}| the PR is created | the PR is linked by `workItems` on creation; comment with a 1–3 line summary |
| I say the PR is merged | State → {{#tracker.states.done}}`{{tracker.states.done}}`{{/tracker.states.done}}{{^tracker.states.done}}`Resolved`{{/tracker.states.done}} |
{{/vcs.pr}}| the item turns out blocked or out of scope | comment explaining why; state unchanged |

A failed sync call never blocks the work: say so in one line and continue.
{{/tracker.sync}}{{^tracker.sync}}
None — the team changes work item states in Azure DevOps, not the agent (`tracker.sync: true` turns it on).
{{/tracker.sync}}