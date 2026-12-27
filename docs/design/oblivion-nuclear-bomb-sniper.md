# Oblivion, Nuclear Bomb, and Sniper

The card concepts and milestone order are approved. Oblivion and Nuclear Bomb are released. The Sniper visibility decisions below are approved for a fresh build session. Working card names are used throughout.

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

The real bishop blocks, can be captured, and can give check. Public captures can leave clues, such as a missing queen. The visibility rules below define the temporary square reveals.

The Online authority retains the full position. Redact recipient snapshots, events, history, last-move indicators, animation, and reconnect payloads. Hidden history rows stay redacted after expiry. Visible-board hints with authoritative validation are the proposed interaction for moves blocked by a hidden bishop, with a generic rejection and the clock still running. Test the information revealed by attempts before enabling the card. Solo uses the same information as a human opponent. Pass & Play masks private animation behind the handoff curtain. Enable each mode after its concealment checks.

### Approved visibility rules

- Keep the six-ply timer, the one-hidden-bishop limit per army, and the two-ply reset on capturing an opposing queen. The timer starts after the cast resolves. Count completed plies, including Oblivion refusals.
- **Check reveals the square.** After a ply resolves, show the current square of any concealed bishop that is actually giving check. Keep its origin, the move animation, and its hidden history row private. The reveal lasts while the bishop gives check. If the check ends and the concealment timer is still active, hide the bishop again. A second concealed bishop stays hidden unless it independently qualifies for a reveal.
- **Oblivion has one safety reveal.** At the start of the acting turn, also show a concealed opponent bishop that would check the acting king after the existing no-move status tick. For example, a sick pawn might be the only piece blocking the bishop's diagonal and would disappear on a refusal. The square reveal makes the guaranteed move publicly explainable. Apply it once to the committed position, before showing any targets or odds, and recompute it on the next committed ply. Hovering, selecting a square, or making a rejected attempt never triggers a reveal.
- **Odds use the acting player's view.** Use one shared projection for preview and the actual refusal roll. Keep what the acting player sees, including their bishop and any bishop revealed for check or safety. Remove unseen bishops and their square-specific statuses, along with hidden snares, before simulating threats, blockers, pins and replies. Keep full-board legality with the authority. For an accepted move, a concealed bishop alone cannot lower the displayed chance. A legal reply to actual check or a move that must succeed to keep the king safe displays 100%.
- **Hints and attempts.** Generate hints from the visible position without using secret squares to add or remove markers. A hidden blocker can make a highlighted move fail on the full board. Report a generic rejection, keep the clock running, and spend neither the card nor the ply. Ensure the player can try plausible targets absent from the hints, such as a pawn diagonal that looks empty but could contain a hidden capture. Captures and repeated attempts can provide clues through ordinary play.

### Checks before enabling the card

- Check the six- and two-ply timers, refused plies, captures, expiry, both armies, and check that begins or ends after a status change. Include check with two concealed bishops on the board, and verify that returning from a temporary reveal never upgrades a hidden history row to a full move.
- Compare positions with the same visible board and different unseen bishop squares. The available hints, refusal odds, and outcome at a fixed roll for the same accepted move should agree. Separately test when a true check or the no-move status tick makes a bishop public. Verify a visible enemy still lowers the odds when its capture is legal in the projected position.
- Verify that concealed coordinates stay out of recipient snapshots, effects, duel payloads, reconnect history, DOM and accessibility labels. Check opponent and spectator views, seat changes, Pass & Play handoff, and Solo planning. Use the recorded outcome for replay and private authority state for legality. Confirm that a rejected attempt does not change the board, hand, or history.
- Review the Collection demo and live board at 390 px in both languages. Require each mode to pass its own visibility checks before offering Sniper in its decks.
