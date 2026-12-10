# Installing software-factory

Two ways, same result. Requirements: git, Node.js 18+, and the CLI or MCP server of your tracker and code host
(`gh`, `glab`, `az` / the Azure DevOps MCP, `acli` / the Atlassian MCP) signed in. software-factory never asks for tokens.

## A. Let your coding agent do it

Paste this into Claude Code, Codex, Gemini CLI, Cursor or Copilot, opened in your project:

> Install software-factory in this project by following https://github.com/myk-d/software-factory/blob/main/INSTALL.md (section "For the agent").

## B. By hand

```bash
git clone https://github.com/myk-d/software-factory ~/software-factory
node ~/software-factory/bin/swf.mjs install-global      # the swf-setup skill, for every agent found on this machine
cd <your project>
node ~/software-factory/bin/swf.mjs init --tracker jira --agents claude,cursor   # or run /swf-setup in your agent
node ~/software-factory/bin/swf.mjs update
```

`swf init` writes a starter `.swf/config.json`; `/swf-setup` (or "set up software-factory") does the same interactively and detects the rest.
Optional: `npm link` in the clone gives you a global `swf` command.

---

## For the agent

You are installing software-factory into the user's current project. Talk to the user in their language. Don't commit anything.

1. **Get the code.** If `~/software-factory/bin/swf.mjs` doesn't exist: `git clone https://github.com/myk-d/software-factory ~/software-factory`.
   It exists → `git -C ~/software-factory pull --ff-only`. Check `node --version` ≥ 18 (otherwise tell the user and stop).
2. **Global setup skill:** `node ~/software-factory/bin/swf.mjs install-global`.
3. **Configure the project:** read `~/software-factory/core/setup/swf-setup/SKILL.md` and follow it from step 0, using `node ~/software-factory/bin/swf.mjs` as the CLI.
   It detects the tracker, code host, stack and checks, asks only what's missing, writes `.swf/config.json` and runs `swf update`.
4. **Tell the user** what was generated and the next step: `/swf-map` once, then `/task <id>`. Mention that generated files are local (listed in `.git/info/exclude`), so every teammate runs the setup on their own machine, and that `swf update` refreshes them after pulling a new version.
