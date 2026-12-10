# Merge requests: GitLab

Project `{{vcs.repo}}`. Use the GitLab CLI `glab` (authenticated); if it is missing, ask me to run `glab auth login` — never ask for a token. "PR" in the skills means a merge request here.

| Action | Command |
|---|---|
| list MRs for a branch | `glab mr list -R {{vcs.repo}} --source-branch <branch> --output json` |
| create MR | `glab mr create -R {{vcs.repo}} --source-branch <branch> --target-branch <target> --title "<title>" --description "$(cat <tmp file>)" [--draft] --yes` |
| mark ready | `glab mr update <iid> -R {{vcs.repo}} --ready` |
| MR state (merged?) | `glab mr view <iid> -R {{vcs.repo}} --output json` (`state`) |
| discussions | `glab api projects/:fullpath/merge_requests/<iid>/discussions` (keep unresolved, `resolvable: true`) |
| reply in a discussion | `glab api -X POST projects/:fullpath/merge_requests/<iid>/discussions/<discussion-id>/notes -f body="<text>"` |

`:fullpath` = URL-encoded `{{vcs.repo}}`. Never merge — merging is the user's call.

Linking the item: {{#vcs.itemLink}}put `{{vcs.itemLink}}` in the description (replace `<ref>` with the item's ref){{/vcs.itemLink}}{{^vcs.itemLink}}mention the item's ID or link in the description; `Closes #<id>` only for issues of this same project{{/vcs.itemLink}}.

MR link: `https://gitlab.com/{{vcs.repo}}/-/merge_requests/<iid>` (self-hosted: the instance URL instead of gitlab.com).
