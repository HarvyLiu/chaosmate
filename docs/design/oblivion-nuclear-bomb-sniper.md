# Oblivion, Nuclear Bomb, and Sniper

The card concepts and milestone order are approved. Build Oblivion first in a fresh session after workflow selection. Nuclear Bomb follows. Review Sniper's visibility rules before building it, including the exact check reveal. Working card names are used throughout.

## Oblivion (Chaos)

Play a legal move to replace the current world with Oblivion. Checkmate is its win condition. Fear starts on the next ply, or on the first ply when selected as the starting world. Use the regular numbered awakening rule and append Oblivion as world 5 on the existing d6.

- The moving piece is in danger if a visible enemy could legally capture it on the next ply with ordinary moves or a public effect already in force, including ranged captures. Private cards, unseen pieces, traps, and future status deaths do not enter the estimate. A move ending in danger can be refused, including a danger-to-danger move. Moving out of danger always succeeds. Legal answers to check always succeed. If a no-move status tick would expose the acting king, the move also succeeds.
- Count permanent losses by army from match start, including enemy captures and voluntary sacrifices. Promotions, transformations, and conversion alone add zero. The chance of refusal starts at 10%, rises by 5 percentage points per loss, and caps at 50%. Borrowed Banners uses the count for the army being moved.
- Show the acting player **75% chance to move** for a risky destination at three losses, before they commit. Show **100%** when the move is guaranteed. Use the normal table selection area, with a touch and keyboard path to read the odds before committing, and reuse the same calculation for preview and resolution. Show the army's loss count and base risk in world help. Verify that any future hidden-information interaction cannot expose a hidden piece through the preview.
- Resolve the roll before any duel, move, capture, placement, or card effect. On refusal the piece stays on its origin and the attempted card stays in hand. Spend the ply with ordinary clock charging, increment or budget reset, draw and world roll, en passant expiry, and expiry of the acting seat's unanswered incoming draw offer. Keep castling rights except where a status removes the relevant rook. Tick existing statuses and run the regular end and repetition checks. Include the relevant loss counts in repetition and retain the resolved refusal in the action log so playback never rerolls.
- Example: Nf3 to g5 can be met by the visible h6 pawn, so White sees 75% with three losses. Ng5 to a safe f3 shows 100%. A legal move answering check shows 100%.

Verify refusal boundaries, clock and hand behavior, status deaths, repetition, ordinary chess, and world replacement in the engine, Solo, Pass & Play, and Online. Add a Collection help demo and bilingual copy through the translation sheet. Run the required engine, Worker unit and integration, strict i18n and DOM checks, plus focused table and Collection checks and 390 px review.

## Nuclear Bomb (Jester)

Make a legal move that leaves d4, e4, d5, and e5 free of non-pawns. Remove all pawns, including shielded pawns. The four squares permanently block placement, landing, and sliding lines. Jumps can cross them. The initial pawn wipe can be followed by later pawn creation on open squares. End an active Claim the Throne before checking victory and prevent it from activating again. Other worlds can continue.

Give each survivor one permanent piece-local movement power and one status with its normal timer. Start with a rank-appropriate pool: Moon Courier or Echoing Hooves, Silk Slippers or Masquerade, Tiptoe or Bell Tower, Orbital Crown, Royal Holiday, and a quiet diagonal sidestep for Dragons. Kings get Blunderbuss, bishops, queens, and Dragons get Red Cloak, and rooks and knights can roll Red Cloak or Plague. The powers coexist with public laws. Account for linked losses. Offer the cast only when it has a king-safe result, and roll only among safe outcomes.

Example: White's king leaves d4 for c3, and the last pawn in the center is on e5. The cast clears the pawn and closes the throne. If a bishop is still on e5, the cast is unavailable.

## Sniper (Legendary)

Move a bishop and conceal it for the next six plies. Show **Sniper played** to the opponent and spectators and use **??** for the destination. Conceal the origin as well, including on the cast and later hidden moves. Do not put a marker on its destination. The caster still sees their bishop and the full move. Limit each army to one hidden bishop at a time in the first design. If the hidden bishop captures an opposing queen, reset its remaining concealment to two subsequent plies, even if that shortens the previous timer.

The real bishop blocks, can be captured, and can give check. Public captures can leave clues, such as a missing queen. The proposed check exception shows the checking bishop's current square only while it gives check. Confirm whether checking should instead reveal both bishops, or reveal the checking bishop's origin and destination, before implementation.

The Online authority retains the full position. Redact recipient snapshots, events, history, last-move indicators, animation, and reconnect payloads. Hidden history rows stay redacted after expiry. Visible-board hints with authoritative validation are the proposed interaction for moves blocked by a hidden bishop, with a generic rejection and the clock still running. Test the information revealed by attempts before enabling the card. Solo uses the same information as a human opponent. Pass & Play masks private animation behind the handoff curtain. Enable each mode after its concealment checks.
