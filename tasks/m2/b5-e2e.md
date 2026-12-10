# B5: two-browser end-to-end audit
Read `tasks/m2/b-common.md` first. Design section 8 "Two browsers" (all of it). Runs after B1-B4. wrangler port 8787.

## You own
`tests/audit/online.cjs` (new). Read, don't edit, the screens; report UI bugs you find with file:line.

## Build
Using `tests/audit/cdp.cjs` and the `debug` frames (seeded RNG, clocks) via `TEST_HOOKS=1`: start `npx wrangler dev --port 8787 --var TEST_HOOKS:1 --var ALLOW_FILE_ORIGIN:1` from `server/`, open two pages at `index.html?server=ws://127.0.0.1:8787`, and cover every item of section 8 "Two browsers": setup Online, create, read the code from the DOM, join on page 2, ready, 1.e4 e5 and a card move by real mouse input, a seeded Chaos draw and a duel; the privacy check over every `Network.webSocketFrameReceived` payload (parse JSON, allow card ids only in the listed fields; no substring search); no DOM node on either page shows a card the opponent holds; reload page 2 mid-match and it returns to the same position; resign by the waiting seat; rematch swaps colours; a reduced-motion run; the online screen at 390 px with no overflow. How a test reaches the `debug` frame (a test-only page hook, or its own WebSocket) is your call; the server must keep rejecting `debug` without the flag. Always stop wrangler and Chrome in `finally`.

## Checks
`node tests/audit/online.cjs` passes (report the count) twice in a row (flake check); then the full existing suite once.
