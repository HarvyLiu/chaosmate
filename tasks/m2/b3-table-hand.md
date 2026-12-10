# B3: table and hand online
Read `tasks/m2/b-common.md` first. Design section 6 last paragraph ("Screens"), section 7 "Table and moments online" (menu part), "Connection states" (opponent bar). wrangler port 8793.

## You own
`app/screens/table.js`, `app/styles/table.css`, `app/ui/hand.js`, `app/styles/hand.css`.

## Build
- When `CM.match.seat` is set: the board orients to `armyOf(M.seat)` and never flips on `handoff` (there is none online); the hand always shows `M.seat`'s cards, the opponent bar shows `handCount` backs as today. Otherwise exactly today's behaviour (table.js ~396-407, hand.js ~69-70, ~499).
- Input: the table already routes clicks through `CM.session.select/attempt`; those refuse off-turn online. Make sure a refused click online gives no misleading highlight, and that the board shows a waiting state while phase is `resolving` after a sent move (no optimistic move).
- Hand reveal: online, the `reveal` event comes only for `M.seat`; rise-in/flip of `newest` as today, without waiting for a curtain `cover` signal (none online).
- Opponent bar: "Reconnecting 1:54" (counting down from `lobby.seats[other].graceUntil`, from bus `net`) in the bar's existing secondary text slot; clears when it's gone.
- The match menu lives in moments.js `CM.moments.pause()` (B4 owns it); table.js only opens it. Keep the fallback menu in table.js (~506) consistent if you touch it.
- Errors in the match (`net` with `error`): `CM.shell.toast(CM.screens.online.copy(code))` (B1 provides `copy`; fall back to `error.message` if absent).

## Checks
`node tests/audit/table.cjs` (120) and `node tests/audit/hand.cjs` (302) unchanged; a manual two-page run: Black's page shows the board from Black's side from move 1, each hand shows only its own faces, off-turn clicks do nothing. 390 px + dark screenshots of the table online from Black's side.
