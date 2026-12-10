# B4: moments online
Read `tasks/m2/b-common.md` first. Design section 7 "Table and moments online" and "Connection states"; section 4 "Grace" and "Leaving". wrangler port 8794.

## You own
`app/screens/moments.js`, `app/styles/moments.css`.

## Build (online = `CM.match.seat` set; Pass & Play untouched)
- No handoff curtain online (none is emitted; make sure nothing waits for one).
- Duel: the non-chooser sees the existing sealed view with "Waiting for Black" (the chooser's seat) instead of "Hand over the device"; the chooser picks as today; `duelChoose(n, CM.match.seat)`. `cover` signals still go out so the table and hand behave.
- Game over: **Rematch** sends `CM.online.ready(CM.decks.get(<seat for the next match>))` and shows "Waiting for your friend" until the next `start`; colours swap (D10), so the deck is the one saved for the new seat; **Leave room** (`CM.online.leave()`, title). Pass & Play keeps Rematch/Title as today.
- Match menu online (`pause()` ~line 602, opened by the table menu button): Resign (confirm dialog), Leave match (confirm, "counts as resignation", then `CM.online.leave()` and title), How to play, and the RTT from `CM.online.state()` as a quiet line; no pause and no clock stop online.
- `CM.moments.describe` gains "by abandonment" for results ending in `abandoned`.
- Reconnect dialog: own connection lost for over 3 s (`net` state `reconnecting`): non-dismissible `CM.shell.dialog` "Reconnecting" with Leave match; closes itself on the next `net` state `playing`/`lobby` (i.e. after `welcome`). `closed` -> a dialog with the reason copy (`CM.screens.online.copy`) and a Title button.

## Checks
`node tests/audit/moments.cjs` (304) unchanged; manual two-page run through a duel, a resign by the waiting seat, rematch with colour swap, and a reconnect (reload page 2). 390 px + dark screenshots of duel waiting, game over online, reconnect dialog.
