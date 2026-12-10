# Pull requests: GitHub

Repository `{{vcs.repo}}`. Use the GitHub CLI `gh` (authenticated); if it is missing, ask the user to run `gh auth login` — never ask for a token.

| Action | Command |
|---|---|
| list PRs for a branch | `gh pr list --head <branch> --state open --json number,url,title,isDraft` |
| create PR | `gh pr create --base <target> --head <branch> --title "<title>" --body-file <tmp file> [--draft]` |
| mark ready | `gh pr ready <number>` |
| PR state (merged?) | `gh pr view <number> --json state,mergedAt,url` |
| review threads | `gh api graphql` with `repository.pullRequest.reviewThreads` (keep `isResolved: false`), plus `gh pr view <number> --comments` for general comments |
| reply to a review comment | `gh api repos/{{vcs.repo}}/pulls/<number>/comments/<comment-id>/replies -f body="<text>"` |
| general PR comment | `gh pr comment <number> --body-file <tmp file>` |

Write PR bodies and comments to a temp file and pass `--body-file` (no quoting problems). Never merge — merging is the user's call.

Linking the item: {{#vcs.itemLink}}put `{{vcs.itemLink}}` in the PR description (replace `<ref>` with the item's ref){{/vcs.itemLink}}{{^vcs.itemLink}}GitHub issue of this repository → `Closes #<id>` in the description; any other tracker → the item's ID and link, without closing keywords{{/vcs.itemLink}}.

PR link: `https://github.com/{{vcs.repo}}/pull/<number>`
