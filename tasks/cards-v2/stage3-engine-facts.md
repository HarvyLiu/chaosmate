# Cards v2 stage 3: engine facts for the UI agents (read, don't change)

The engine, server and session work is done and tested by the main session. Do not edit `game.js`, `app/core/decks.js`,
`app/core/session.js`, `server/` or `tests/engine.cjs`. Rules: `docs/design/cards-v2.md` sections 2.1-2.7 and 7.

## Cards (43 in all; 7 new, all kind **Status**)
| id | name | rank | piece it moves |
|---|---|---|---|
| tin | Tin Soldier | Rare (1) | any non-king |
| cloak | Red Cloak | Epic (2) | any non-king |
| duckling | Ugly Duckling | Epic (2) | pawn |
| blunder | Blunderbuss | Mythic (3) | king (never castling) |
| snare | Snare | Mythic (3) | any (normal move), then hides a snare |
| potion | Love Potion | Jester (6) | queen |
| plague | Plague Rat | Jester (6) | pawn, knight or rook |
None is a law (Pandemonium or Unhinged).

## Statuses: `s.status` (absent until the first one)
Array of `{kind, at, owner, plies?, n?, seat?}`. `owner` is an army. Kinds are never card ids:
| kind | from | on | number to show |
|---|---|---|---|
| `shield` | Tin Soldier | piece | turns left = `Math.ceil(plies / 2)` (2, 1) |
| `taunt` | Red Cloak | piece | none (lasts the opponent's next turn) |
| `cygnet` | Ugly Duckling | pawn | `n` captures so far (0 or 1) of 2 |
| `gun` | Blunderbuss | king | turns left = `Math.ceil(plies / 2)` (4..1) |
| `charm` | Love Potion | queen | turns left = `Math.ceil(plies / 2)` |
| `follower` | Love Potion | converted piece | none |
| `sick` | Plague Rat | pawn/knight/rook | turns to death = `Math.ceil(plies / 2)` (3..1); urgent when `plies <= 2` |
| `trap` | Snare | an empty square | none; has `seat` (who hid it) |
Piece statuses move with their piece. Online, the server strips the other seat's `trap` entries, so a client only ever
sees its own. **Pass & Play** holds every trap: show a trap only while the hand of `trap.seat` is up (the seat whose turn
it is and whose hand is revealed), never during the handoff curtain or on the other seat's turn.

## Effect results (`applyEffects`, session `effect` events, `M.lastMove.effects`)
- `{kind: 'trap', seat, at}`: a snare was hidden (owner only online).
- `{kind: 'spring', seat, at, piece, result, by}`: `result` 'sprung' (the piece on `at` died), 'cleared' (an enemy king
  stepped on it; nothing died), 'held' (it did not spring because that would expose the mover's king; online only `by`,
  the owner, gets it). `piece` is the letter that stepped on it.
- `{kind: 'die', seat, at, piece}`: a plague death (no capture, no points).
- `{kind: 'convert', seat, at, piece}`: Love Potion won the piece on `at` (now `piece`, the mover's colour).
- `{kind: 'defect', seat, at: [squares]}`: the charmed queen gave check, so she and her followers on these squares
  changed sides.
- `{kind: 'grow', seat, at, piece}`: Ugly Duckling's pawn became `piece` (N/B/R/Q) after its second capture.
Several can come in one move (e.g. a convert and two deaths). Board changes are already in `M.s` when the event fires.

## Pick phase (session)
`M.phase === 'place'` now covers three kinds: `M.placing = {from, to, promo, squares, kind}` with `kind` `'place'`
(Drummer Boy pawn, as before), `'snare'` (pick the hidden snare square) or `'convert'` (a charmed queen picks the enemy
neighbour to win). The `place` event detail carries `kind`. `CM.session.place(sq)` and Back work the same for all kinds.
A charmed queen's ordinary (no card) move can need a `convert` pick too.
