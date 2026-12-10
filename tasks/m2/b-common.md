# M2 feature batch: rules for every B writer
Read `tasks/m2/common.md` (all of it applies) and `tasks/v3/common.md` sections "Non-negotiables" and "Integration hooks" (screen contract, DOM rules, motion rules). Design: `docs/design/online.md` sections 6 (last two paragraphs) and 7; look: `docs/design/ui-v3.md` sections 4-6 and `app/styles/tokens.css` + `base.css`.

- **One look.** Use the existing tokens and component kinds only (`.btn` variants, segmented, chips, panels, `CM.shell.dialog`, `CM.shell.toast`, the menu item kind on the title). The only new kind is the approved code text field (B1). No new colours, fonts or shadows outside tokens.
- **Pass & Play unchanged.** Every online branch is keyed on `CM.match.seat` (null in Pass & Play) or `CM.online.state()`; existing audits keep their counts unless your brief says otherwise.
- **The client API** is in `app/core/online.js`, `app/core/config.js` and the `CM.session` header comment (built in foundations). Read those headers; don't edit core files (report needs).
- **Running a server for manual checks:** from `server/`, `npx wrangler dev --port <your port> --var TEST_HOOKS:1 --var ALLOW_FILE_ORIGIN:1` in the background; open `index.html?server=ws://127.0.0.1:<port>` through `tests/audit/cdp.cjs` (two pages for two players). Stop it by PID when done.
- **Screenshots** of each screen you change: 390 x 844 (touch) and dark mode, plus 1440 x 900, saved under `%TEMP%\opencode\m2\`. Check DOM/text first; screenshots only for the visual.

## Foundations lessons
- `CM.online.create/join` resolve to `{ok, code, seat, error}` and never reject. `net` also carries `reason` (`expired`, `abandoned`, `left`, `gone`) on `closed`; error codes also include `replaced` (close 4000: another tab took the seat) and `server` (network failure, or no server configured). `CM.online.state().rtt` holds the last ping RTT.
- `CM.config.server()` returns null when the `cm-server` meta is empty on a non-local origin (production today): create/join then fail with `server`. Setup must not offer Online in that state (B2).
- Online there is no `handoff`; `reveal` comes only when your own seat becomes active; when the opponent becomes active no event fires (phase returns to `play` silently after `settle`). A `welcome` re-emits `start` with `online: true`: screens must rebuild from it (reload/reconnect path).
- Every `update` carries `seat` (the receiver's seat); seats swap on rematch and `CM.match.seat` follows. `CM.session.quit()` online only detaches the session (the room stays open); leave the room for good with `CM.online.leave()`.
- The user's own settings are restored only when the room closes or on leave, not after each match (a rematch needs the room's settings).
- Start wrangler as `node node_modules/wrangler/bin/wrangler.js dev --port <port> --var TEST_HOOKS:1 --var ALLOW_FILE_ORIGIN:1 --persist-to <a temp dir of yours>` from `server/` (so `taskkill /T /F /PID` stops it cleanly and state isn't shared). Never use 8787 except B5. `server/test/room.int.mjs` shows how to drive `debug` frames (seed, clocks, shift).
- `node tests/audit/moments.cjs` can fail its reduced-motion duel check under machine load (other writers running Chrome); re-run it alone once before treating it as yours.
- Local `wrangler dev` adds a few ms per message; CPU is a known open item (R1), not yours.
