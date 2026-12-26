---
name: night-prep
description: Evening interview before a night run — for each listed {{tracker.label}} item, read it and the code it touches, then ask me the open questions one at a time (the ones that change the design first, each with your best guess), record my answers in the item's note and queue it for tonight. Invoke only by name (/night-prep).
argument-hint: <id> [<id> ...]
disable-model-invocation: true
---

Items for tonight: **$ARGUMENTS**

**Language:** questions to me in {{language.replies}}; the notes in {{language.content}}. CLAUDE.md, CLAUDE.local.md, AGENTS.md and memory rules override anything here.

Tonight nobody answers questions, so every choice the night run makes alone becomes an `ASSUMED:` line I may have to undo in the morning. Ask them now, while I'm here. Spend little: this is not planning or implementation.

## Per item, in the given order

1. **Read narrow:** the item as in [tracker.md](tracker.md) (fields, AC, comments, relations); the project map (`<main-checkout>/.swf/map/overview.md` and the cards for its area); only the code those point to, with `grep -n` and ranges. An existing note (`<main-checkout>/{{paths.notes}}/<id>.md`) → read it first, with its `ASSUMED:` and `WAITING:` lines and `Rejected`; don't ask what it already settles.
2. **List what's unclear**, ranked: questions whose answer changes the design or the scope first, then those that change behavior the user sees, last the details. Drop anything the code or the item already answers, and anything the night run can safely decide and record.
3. **Interview me, one question per message.** Each: the question, why it matters in one line, and your best guess (`I'd go with …`), so I can answer "yes". Stop when what's left no longer changes the outcome, at most 6 questions per item. "Skip" from me → it stays for the night run to decide and record as `ASSUMED:`.
4. **Write the note** ([protocol.md](protocol.md)): create it when missing (`Run: auto`, `Status: planning`, `Step: 1 — context`, Lock free, Summary, Context with the AC verbatim and the sources). Every answer goes under `Decisions & assumptions` as `- <decision> — from /night-prep (<date>), <why>`; under Next a line `ANSWER (<date>, night-prep): <question> → <answer>` for each, so the night run checks them against its plan. A `WAITING:` an answer settled → remove it and set `Status: planning`. Log: `- MM-DD HH:mm [<tool>] night-prep: <n> questions answered`.
5. Tell me the outcome in one line: `<id>: <n> answered, <n> left to the night run`.

## At the end

- Items that are not ready for tonight (an answer turned it into a bigger change, a dependency isn't done, I said wait) → leave them out and tell me why in one line each.
- Queue the rest: `node {{swfBin}} night add <ids>`, and show its output line. Don't start the run.
