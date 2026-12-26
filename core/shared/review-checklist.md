# Review checklist

Generic — replace with a project file via `docs.reviewChecklist` in `.swf/config.json`.

- Each AC implemented; nothing outside the item's scope changed.
- Errors handled once, visibly to the user where it matters; no swallowed exceptions.
- Loading, empty and error states present for new data views.
- No hardcoded user-visible strings where the project localizes.
- No secrets, debug output or commented-out code.
- New behavior covered by tests; no weakened or skipped tests.
- Names and structure follow the surrounding code.
- No source file grows past 1,000 lines without a stated reason to keep it together.
