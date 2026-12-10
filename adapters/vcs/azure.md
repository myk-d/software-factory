# Pull requests: Azure DevOps Repos

Organization `{{vcs.org}}`, project `{{vcs.project}}`, repository `{{vcs.repo}}`. PR comments are ADO threads — never use `gh`.

| Action | Claude Code (ADO MCP) | Other agents / CLI |
|---|---|---|
| list PRs for a branch | `mcp__azure-devops__repo_pull_request` `action: list`, `sourceRefName: refs/heads/<branch>` | `az repos pr list --source-branch <branch>` |
| create PR | `mcp__azure-devops__repo_pull_request_write` `action: create`, `sourceRefName`, `targetRefName`, `workItems: "<id>"`, `isDraft` | `az repos pr create --work-items <id>` |
| list threads | `mcp__azure-devops__repo_pull_request_thread` `action: list`, then `list_comments` per thread | ADO MCP equivalent |
| reply in thread | `mcp__azure-devops__repo_pull_request_thread_write` `action: reply` | ADO MCP equivalent |

Always pass `project: "{{vcs.project}}"` and `repositoryId: "{{vcs.repo}}"`.
The work item is linked through `workItems` — nothing to add to the description.

PR link: `https://dev.azure.com/{{vcs.org}}/{{vcs.project}}/_git/{{vcs.repo}}/pullrequest/<pr-id>`
