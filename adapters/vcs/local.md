# Version control: local git, no pull requests

Work happens directly on `{{git.base}}` in the main checkout — no feature branches, no worktrees, no PRs.

- **Start of an item:** the working tree must be clean (`git status --short`). Not clean → show me what's there and ask (commit, stash or keep) — never stash or discard on your own. Record `git rev-parse --short HEAD` as `Base:` in the note: every review and diff of this item is `<base>..HEAD` plus uncommitted changes.
- **Diff of an item:** `git diff <base>` (committed + uncommitted); `git diff --stat <base>`.
- **Commits:** {{git.commit}}. Only after I approve the proposed commits.
- **Push:** only when I ask (`git push {{git.remote}} {{git.base}}`). No remote → just say so.
- **Never** rewrite history (`reset --hard`, `rebase`, `commit --amend` of pushed commits, force-push) unless I ask for that exact operation.
