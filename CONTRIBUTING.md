# Contributing

Thanks for wanting to help. Issues, ideas and pull requests are welcome.

## Before you start

- **Bugs and ideas:** open an issue first, with what you did, what you expected and what happened (agent, tracker, code host, `swf` version). Never paste tokens, `.env` contents, browser sign-in files or private code.
- **Security problems:** don't open an issue — see [SECURITY.md](SECURITY.md).
- **Bigger changes** (a new command, a change to the note format or the task flow): describe them in an issue and wait for a reply before writing the code, so your time isn't wasted.

## Making a change

1. Fork the repository and create a branch from `main` (`fix/…`, `feat/…`, `docs/…`).
2. Keep it small and focused: one change per pull request.
3. Run the tests: `npm test` (Node.js 18+, no install needed).
4. Open a pull request to `main` describing what changed and why, and how you tested it with a real agent if the change touches a skill.

Only the maintainer merges pull requests and pushes to `main`, `development`, `staging` and `production`. Review comments have to be resolved before a merge.

## Guidelines

- **No dependencies.** The CLI and dashboard use only Node.js built-ins.
- **Skills are prompts.** Keep them short, concrete and agent-neutral: they are rendered for Claude Code and for every agent that reads `.agents/skills`. Anything Claude-only (subagents, models) goes inside `{{#subagents}}…{{/subagents}}`.
- **Never weaken the safety rules:** confirmation before commits and pull requests, no merging, never reading or printing secret files, the tracker as the source of truth.
- **Trackers and code hosts are adapters:** a new one is a single file in `adapters/tracker/` or `adapters/vcs/`, plus an example config in `examples/` that `npm test` renders.
- Code, docs and commit messages in English. Commits: `type: summary` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`).
- Update [README.md](README.md) and [docs/config.md](docs/config.md) when you change commands or config fields, and add a line to [CHANGELOG.md](CHANGELOG.md).

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
