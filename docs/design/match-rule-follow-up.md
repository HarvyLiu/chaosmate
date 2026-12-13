# Match rules follow-up

The December 13 playtest requests cover automatic threefold repetition, mutual draw requests below Resign, missed escapes from check, and waiting for White's opening move in Classic. Build in a fresh Balanced main session with zero subagents.

## Threefold repetition

- End the match automatically on the third occurrence in Solo, Pass & Play, and Online. Count the starting position and record each subsequent position once after the authority commits the move and settles its rule effects, card draws, and world die. Resolve existing world wins, checkmate, and stalemate first, including an Online end check that spans alarms.
- Compare the position for play. Include the side to move, board, castling rights, a usable en passant opportunity, controller and loan state, active and woken Worlds, Laws, live statuses and linked pairs, and the card state that can affect future moves or draws. Ignore elapsed time, clocks, scores, presentation or sequence counters, and generated pair IDs when the same squares are linked. Keep comparisons and tallies within match authority so they do not expose private card or trap state.
- A rematch starts its own tally. For a persisted Online match created before this feature, start from its first available authoritative state after the update. Existing public move history lacks the private snapshots needed to give earlier occurrences credit.

## Draw request

- Place **Request draw** directly below **Resign** in the match menu for Pass & Play and Online. The other human player can accept or decline. In Pass & Play, use a confirmation labelled for the responding seat. Online, send an authenticated offer and response and retain a pending offer on reconnect. An unanswered offer expires after the responding seat commits its next move.
- A confirmed request ends the match as a draw by agreement. The match clock and ordinary deadline ordering continue during offers. The board remains playable. Settle any already-committed result before accepting an offer. Keep an in-progress fight or blocking presentation intact.

## Escapes from check

- Plague Rat immunity applies when the piece transforms. Clear sickness on an immune promotion or Dragon before the same move's plague death step. A rook or knight promotion can still die from sickness. Only offer and accept promotion choices whose resulting complete action leaves the king safe. Test that ordinary moves remain safe even when the player selects a promotion directly, the computer supplies one, or a timeout picks one.
- Keep the end scan consistent with the complete legal actions. A sick knight fusing into an immune Dragon can provide a defense that the same knight jump cannot. The fast path needs to see that held Dragon card even without Split Crown links. Keep genuine mate and stalemate, including outcomes under Worlds and Laws.
- The read-only audit found that the current engine declares mate in both fixtures. In each, White's king is on h8, the Black rook is on b8, Black's king is on f7, Black's knight is on f6, and White moves. In the promotion fixture, an infected White pawn on e7 has one tick left. The e8 bishop or queen can block; a rook or knight cannot survive. In the fusion fixture, the White knight on c7 has one tick left, White also has a knight on a2 and bishop on b2, and Here Be Dragons is the only defense. Moving the immunity test before the tick in memory allowed the fusion but the mate scan still rejected it. The shipped engine suite passed all 171 tests before the fix.
- Continue the escape audit across the current card rules, status interactions, and end-check shortcuts. For each additional fix, capture a position under the existing rules and verify that it stays playable through the same authority paths as a normal turn.

## Classic opening clock

- In Classic, both clocks stay at their initial time until White's first legal action finishes, including in rematches. Let White act while both clocks are stopped. Start the clock of the seat controlling Black's turn when that turn becomes actionable through the existing presentation or Online settle flow. Apply the opening move's usual increment and card clock bonus. The same opening rule applies in Solo, Pass & Play, and Online. Standard keeps its opening per-move budget.
- Verify that the Solo computer opens when the human is Black even though the board clock has not started. Keep turn readiness independent of clock charging. Ensure resuming or reconnecting before the first move does not start the timer. Once play has started, retain the established Classic flag and combat timing.
- A deterministic Online reducer check on the current build showed White at 55.26 seconds and Black at 60 seconds five seconds after a Classic Bullet room started, with zero committed moves. The local session also arms its countdown at match start or, in Solo, when the opening presentation releases the turn.

## Acceptance

- Engine regressions cover ordinary chess, both plague fixtures and the safe promotion choices, card-only defenses, the affected victory conditions, and positions that look alike but differ in legal rights, card state, or statuses.
- Verify session and room parity for automatic repetition, accept and decline, offer expiry, reconnect, rematch, and concurrent move or flag handling. Verify full Classic clocks before the opening across all modes, the transition to Black's turn, time loss after that transition, and Standard's timed opening.
- Verify the menu and result text in English and Traditional Chinese. Import Traditional Chinese through the translation sheet. Run the relevant browser checks and inspect the existing menu on a narrow viewport before the verified local commit. Production push and deployment require separate approval.
