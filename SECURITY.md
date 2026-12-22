# Security

## What software-factory is — and isn't

software-factory is a set of instructions (skills and agent prompts) plus a small Node.js CLI that you install and run **on your own machine**.
It has no server, no account, no telemetry and no dependencies. Nothing is sent anywhere by software-factory itself.

- The **coding agent** you use (Claude Code, Codex, Gemini CLI, Cursor, Copilot …) does the work, under that agent's own permission settings and terms.
- Trackers and code hosts are reached only through **your** tools and sign-ins (`gh`, `glab`, `az`, `acli`, MCP servers). software-factory never asks for, stores or prints tokens or passwords.
- The `swf` CLI runs `git`, the check commands **you** put in `.swf/config.json`, and those tools. Treat the config like any script in your repository: a check command is executed as written.
- The optional dashboard listens on `127.0.0.1` only, accepts requests only for `localhost` / `127.0.0.1`, reads your progress notes and agent transcripts, and writes only to progress notes (status changes and answers you make on the board).
- In Claude Code, `swf update` also adds deny rules to `.claude/settings.local.json`: no pushes to protected branches, no force-push, no PR merges, no reading or editing your local secret files ([docs/config.md](docs/config.md#guard--limits-enforced-by-claude-code)). They are enforced by Claude Code itself, not by the prompt — but they match commands as written, so they are a second line of defence, not a sandbox.
- The visual check's saved browser sign-in (`~/.swf/auth/<project>.json`) stays in your home folder, outside the repository. Delete it at any time.

## Your responsibility

software-factory is provided "as is", without warranty of any kind (see [LICENSE](LICENSE)). Once installed, it runs entirely under your control, so **you are responsible** for:

- the configuration you write, the commands it runs, and the permissions you grant to your coding agent;
- reviewing every plan, commit and pull request before it is pushed or merged — software-factory asks for confirmation at those points and never merges, but it cannot guarantee that agent-written code is correct or safe;
- keeping secrets out of the repository, prompts and notes, and following your organization's policies on using AI agents with its code and data;
- any changes you make to the skills, agents or CLI, and any results of running them.

The maintainers are not liable for any damage, data loss, leaked information, cost or other consequence of installing, configuring, modifying or running software-factory.

## Reporting a vulnerability

If you find a problem in software-factory **itself** — for example a skill that could make an agent print a secret file, or a way for a web page to reach the dashboard — please report it privately through GitHub: **Security → Report a vulnerability** on this repository. Don't open a public issue.

Include what you found, how to reproduce it, and the version (`swf --version` or `package.json`). You'll get an answer as soon as possible; there is no bounty.

Problems in your coding agent, tracker or code host belong with their vendors.
