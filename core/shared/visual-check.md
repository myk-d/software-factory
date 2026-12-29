# Design input and visual verification (browser)

Generic rules — a project can replace this file via `docs.visualCheck` in `.swf/config.json`.
`<repo>` = the worktree (or checkout) you work in. The app URL and viewports are given in the `/task` skill (step 6).

**Browser tools.** Claude Code: Playwright MCP (`mcp__playwright__*`). Not connected → tell me once:
`claude mcp add playwright -- npx @playwright/mcp@latest --caps=storage`, and mark the check "not run". Connected but without
`browser_storage_state` / `browser_set_storage_state` → the sign-in can't be saved: tell me once to add `--caps=storage` to its args. Other agents: their built-in browser or a Playwright MCP, same steps.

**Saved sign-in.** `swf browser-auth` (the full `node …/bin/swf.mjs` command is in the `/task` skill) prints the file that keeps this app's sign-in (cookies + localStorage), outside every repository.
Pass that path to the storage tools as `filename` and nothing else: **never read, print, copy or open the file**, and never list storage values (`browser_cookie_*`, `browser_localstorage_*`, `browser_sessionstorage_*`) — they hold tokens.

## A. Design — whenever a design link exists

1. Collect design links: my message, the item, its parent, comments.
2. Read only the nodes the item needs: one design screenshot + structure (spacing, typography, colors, states) + variables when exact tokens matter. Design tools are **read-only**.
3. No design, or gaps in it → `ui-rules.md` (next to this file) decides shape, spacing, hierarchy and color; the project's design system still wins.
4. Generated code is a reference only: build with the project's components and tokens; map values to the nearest token, note it when none fits.
5. Design contradicts the AC → the AC wins; tell me.

No design link for a UI item → say so and follow similar existing screens.

## B. Visual check in the browser — every UI change

After implementing, before calling the item done. Skip only for changes with no UI impact, and say so.

1. **Never start, restart or stop the app yourself.** Ask me to run it from `<repo>` (branch `<branch>`) and wait for my "running" — don't poll. Agents that can't ask return `NEEDS_USER: <what>`.
2. **Open:**
   - A browser tab of this app is already open (an earlier check in this session) → reuse it, don't restore anything.
   - Otherwise, the saved sign-in exists (`browser-auth` says `saved …`) → `browser_navigate` to the app URL, `browser_set_storage_state` with that file, then navigate to the app URL again.
   - Still a sign-in page (or no saved file) → **never type credentials**; ask me to sign in in the opened window and wait for "signed in". Then save it at once: `browser_storage_state` with `filename` = the `browser-auth` path. A sign-in that lives only in sessionStorage can't be saved: it survives only while the tab stays open — say so once.
   - Signed in from the saved file but the app shows an expired session → `swf browser-auth --clear`, ask me to sign in, save again.
3. **Walk the AC** on the changed screen: `browser_snapshot` for structure and refs, `browser_click` / `browser_type` / `browser_fill_form` to interact. Cover the states the change affects: dialogs/drawers, validation errors, loading/empty/error, disabled/readonly, long texts.
4. **Check — text first, pictures last** (snapshots are cheap, screenshots are images and expensive):
   - structure, texts, labels, states → from `browser_snapshot`; no raw i18n keys, no missing elements;
   - `browser_console_messages`: no new errors; `browser_network_requests`: no unexpected 4xx/5xx;
   - responsiveness and look: `browser_resize` to **375, 768 and 1440 px** wide (plus any other configured viewport), snapshot, and one screenshot per changed screen at each of those widths; check them against the `ui-rules.md` checklist (radius, spacing, alignment, focal point, decoration, density, color, responsiveness, product identity);
   - look and feel against the design: **one** `browser_take_screenshot` per changed screen/state, saved to a file (`filename`), opened only to compare with the design.
   - Don't re-snapshot a page that didn't change. At most ~9 screenshots per item (3 widths × changed screens / states) unless I ask for more.
5. **Data safety:** local config may point at a shared environment. Prefer read-only checks; ask before deleting, sending or notifying anything real; clean up test data you created.
6. **Fix and re-check** only the affected steps. A server-rendered app may need a restart → ask me and wait.
7. **Evidence:** screenshots in `<notes>/<id>-screens/`; under Verification in the note: pass, or numbered discrepancies (expected vs. actual + screenshot path), plus console/network findings, and what was checked against `ui-rules.md` and what was fixed.
8. **Leave the browser open** (don't `browser_close`): the next check in this session reuses the signed-in tab. Tell me I can stop the app.

Couldn't check (app not running, no login, startup errors) → say exactly what blocked it. Never report the UI as verified when it wasn't.
