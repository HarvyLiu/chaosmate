# F3: client core (session online mode, CM.online, config)
Read `tasks/m2/common.md` first. Design: `docs/design/online.md` sections 2, 4 (reconnect, opening the page again, grace), 5 (Display), 6 (all). Source: `app/core/session.js`, `app/core/bus.js`, `app/core/settings.js`, `app/core/decks.js`, `index.html`, `tests/flow.html` (pattern for your new flow page), `tests/audit/smoke.cjs` (how flow.html is run). The server is being written in parallel; build against the protocol and view contract in the design and common.md, not against server code.

## You own
`app/core/session.js`, `app/core/online.js` (new), `app/core/config.js` (new), `index.html` (only the two new script tags plus `<meta name="cm-server" content="">`), `tests/online-flow.html` (new), and the line in `tests/audit/smoke.cjs` that runs it (add a run of online-flow.html next to flow.html; smoke's count goes up by the checks you add, say by how many).

## Build
- **session.js**: section 6 table exactly. Every online branch is a guard at the top (`if (link) return ...`) so Pass & Play bodies stay textually the same: `git diff app/core/session.js` should show only added lines plus the new exports. `fromView(view, seat)` builds `CM.match` (opponent hand and decks as arrays of `null`). `receive` handles `welcome`, `update` (including the `start` event), `error` (unlock: phase from last view), keeping the existing `dispatching`/`settleQueued`/`generation` guards. Clocks: online `tick` counts down only the server's `running` seat from the receipt time + `startsIn`, clamps at 0, never ends a match.
- **online.js** (`CM.online`): HTTP create/join (`fetch` to `CM.config.http()`), socket open + `hello`, `ping` every 20 s with RTT, loss detection (close, or no pong in 10 s), backoff 0.5,1,2,4,8,8... s +-20% jitter, `localStorage['cm.online']` per section 4, `resume()`, `leave()`, settings adoption per D9 and Q5: on join, save the user's current `CM.settings.values()` and `set()` the room's; restore them when the online match/room ends or on leave. Emits `net`. Attaches/detaches `CM.session`. Errors from HTTP map to `{code, message}`; leave user-facing copy to B1 (they own the wording), but keep `code` exact.
- **config.js** (`CM.config`): design section 6 last paragraph; `server()` gives the ws base, `http()` the https/http base.

## tests/online-flow.html
Fake link (no server): feeds recorded server messages (`welcome`, `update` with `start`, a quiet move, a card move with `world`, a duel round, `over`, `error` with and without a following `welcome`) and checks: events emitted and their order, `CM.match` contents (own hand ids, opponent `null`s), input unlocks after `error`, `reveal` only when `M.seat` becomes active, no `handoff` ever, `select`/`arm` refused on the opponent's turn, Pass & Play still works after `detach()` in the same page. Prints `PASS n` / `FAIL ...` like flow.html.

## Checks
Full existing suite with unchanged counts (smoke grows only by your new page's line), online-flow.html passes headless.
