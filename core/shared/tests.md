# Tests (mandatory step)

Generic rules — replace with a project file via `docs.tests` in `.swf/config.json`.

Every work item ends with tests for **its scope**: update the tests the change affects, add tests for new or changed behavior. Not done while those are missing or failing.

1. **Find affected tests** — grep the test folders for the changed modules, components, functions and keys. Update assertions and setup to the new behavior. Never delete or weaken a test to make it pass; if expected behavior changed, change the test to match the AC and say so.
2. **Add tests** — happy path per changed AC; edge cases (empty/null, validation errors, loading/empty/error states); for a bug, a regression test that would fail without the fix (reason against `git show <base>:<file>`, don't check out old code).
3. **Run** only the new/changed test files plus those covering the changed code, with quiet output (pipe through `tail -n 30`). Re-run the full output only if a failure is cut off. Don't re-run green tests without a code change.
4. **Report** tests added/updated, what each covers, results.

**A bug item also names its cause.** Once you know the faulty lines: `node <swf> origin --files <path:from-to>` (the command prefix is in the `/task` skill) lists the commit, PR and item that last changed them. Read that change, then write under the note's `## Cause`: `- Caused by: <PR / item / commit> — <what in it broke this>` (or `unknown — <what you checked>`; the last change of a line isn't always the guilty one) and `- Should have been caught by: <test | check | review | AC> — <why it wasn't>`. Record that gap as a `lesson` (the note protocol says how). Name changes, never people.

Pure markup/CSS with no logic → say "no tests: <reason>". A test that only checks "renders without throwing" doesn't count.
