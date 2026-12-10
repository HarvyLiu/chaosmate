# R1: keep every Room invocation under the Workers Free CPU limit (chunked end check)
Read `tasks/m2/common.md` first (its rules apply). Design: `docs/design/online.md` sections 1, 2, 5, 8, 10 R1; evidence in `docs/status.md` ("M2 local evidence (F2)", "M2 stage 2 result"). Load `engineering:system-design` and `engineering:testing-strategy`.

## Why
The user cannot pay: the server must stay on Workers Free. Cloudflare docs: Durable Objects "have the same per invocation CPU limits as any Workers do" (Workers Free: 10 ms); each WebSocket message and each alarm is its own invocation with its own budget; only infrequent overruns are tolerated. Measured locally, the mating move with an 18-card Rapid hand costs 13-20 ms in `wrangler dev` (Node: ~2 ms median, 7-8 ms cold), almost all of it in `ending()` scanning every card.

## The fix (exact by construction; `game.js` stays frozen and remains the only judge)
`ending(s, hand)` returns `''` iff the king-race/hill check does not fire and some card in `{null} + hand` has a legal move; otherwise the same mate/stalemate (or world) string regardless of `hand`. So:
1. At commit, call `ending(s, [])` (world wins and the null-card scan). Non-empty and a world win, or `''`: final, as today. Mate/stalemate string: not final yet; take `cards = distinct playable ids of hands[next]` (same filter as today), check the first `CHUNK` of them with `ending(s, chunk)` in the same invocation.
2. If undecided, store `room.pending = {cards left, verdict string, committedAt, clocks snapshot, ...}` and make `nextAlarm` return `now` while pending. Each alarm checks the next `CHUNK` cards. Any `''` clears pending (game goes on, no message needed). All chunks non-empty: the match ends with the stored verdict exactly as session.js would have ended it at commit (clocks as of commit; the next seat is not charged for the pending time), sent as an `update [over]` with `v+1`.
3. Intents while pending: a `move` that passes `legal()` proves there is an escape, so clear pending and handle the move normally. `resign`/`leave`/`duel` and anything else that could change the result: defer (store it, apply it after pending resolves, unless the match ended by the verdict) so a resign can never beat a mate session.js would have declared. Flag-fall never pre-empts a pending check (the check resolves first; its alarm is `now`).
4. `CHUNK` is one exported constant (start with 4; pick the value from measurements so the worst single invocation in `wrangler dev` is at most about a third of the unchunked worst case in the same run).

## You own
`server/src/match.js`, `server/src/view.js` (only if needed), `server/src/room.js` (only if alarm handling needs it), `server/test/*` (match, parity, view, room.int), `app/core/session.js` / `app/core/online.js` / `tests/online-flow.html` only if the client mishandles an `over` arriving in its own update after a move (check first; resignations already arrive that way), `docs/design/online.md` (amend sections 5 and 10 R1, short), and the R1 lines in `docs/status.md`.

## Tests
- Unit: chunked result equals `ending(s, fullHand)` on every position of the seeded games (assert both directions), including mates where only the last chunk's card escapes, stalemate, world wins, empty hand, duplicates; pending + a legal move by the next seat; pending + resign deferred (mate wins); pending + leave; pending + flag time passed; pending across a hibernation reload (state persists, alarm recomputed); `v` and events.
- Parity: drain pending (run alarms) after each ply, then compare as today; events may now split `[move, draw]` + `[over]`, so compare the concatenated sequence per ply.
- Integration: the existing CPU case; log per-invocation ms for the move message and each alarm chunk; assert the match ends correctly by mate through alarms with no client traffic.
- Then the full existing suite (common.md counts; smoke 18, title 168, online.cjs 2867 run alone).

## Report
What changed (file:line), CHUNK value and the per-invocation ms table (move message vs alarm chunks vs unchunked, same run), check counts, what is still unverified (production timing, alarm latency between chunks).
