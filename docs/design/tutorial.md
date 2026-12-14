# First playable tutorial

Approved December 15, 2026. Playtest baseline is production `a12eb50` and engine `27019df0`.

## Entry and exit

Add **Start tutorial** at the top of the title screen's existing **How to play** guide, above the reference sections. Enter a short, untimed practice table immediately. The lesson is optional and available every time.

The player is White. Reuse the felt table, board, hand, card details, move markers and check treatment. Place a short prompt in a reserved space next to the board, outside the board and hand hit areas. Show the current step as **1 of 3** and announce new instructions to assistive technology. Use text and square or card highlights together. Keep **Exit tutorial** reachable throughout and return to the title screen. At the end, show **Tutorial complete** with **Play** opening the regular Setup and **Replay tutorial** restoring the first position. Exit and reload discard the current attempt.

## One position, three steps

The opening board is a practice position. White has a king on e1 and pawns on c2 and e2. Black has a king on e8, a pawn on e7 and a bishop on f8. White moves first, both hands start empty, and White's deck holds one Rain Boots card. Black's deck is empty. The position starts with castling disabled and no en passant target.

| Step | What the player sees and does | What happens next |
| --- | --- | --- |
| **1. Make a move** | “Select the highlighted pawn, then move it two squares forward.” Cue e2, then e4. Use the standard select-and-move controls. | White commits e2–e4 and draws Rain Boots through the usual draw path. Black replies e7–e5, blocking the pawn. Leave White's hand in view. |
| **2. Play a card** | “Select Rain Boots, then move the blocked pawn to either gold diamond.” On touch, tap the card to open its details, then tap **Select** to arm it. On desktop, clicking or pressing Enter or Space on the card arms it. Both d4 and f4 are valid. | The sideways move spends Rain Boots and ends White's turn. Black plays Bf8–b4+, using the same reply for either landing. |
| **3. Escape check** | “The bishop is attacking your king. Move the king to safety or block the bishop's diagonal.” Use the board's existing check treatment and offer a short hint if needed. “Try moving the pawn from c2 to c3.” | Accept any legal reply. Freeze on the safe board and show completion once the move settles. |

For the first two steps, advance only on the requested move. A different attempt keeps the position and card intact and repeats the relevant cue. Keep the normal cancel and retry behavior when closing card details, disarming the card or clearing a selection. Prompt copy uses the card name from the current locale. The tutorial teaches pawn movement, the normal draw and spend flow, and king safety. Worlds, Laws, Trial by Combat, time controls and deck building stay in the reference guide or regular play.

## Build boundaries

Use a local, in-memory tutorial session and the same engine validation, commits and settle events as the regular table. Keep lesson-specific target checks at the tutorial boundary. Send each Black reply once, after the previous move settles, and validate it through match authority. Keep the board on White's side throughout. Leave the clocks inactive, skip handoff and side-reveal screens, and keep the Solo planner and Online room connection out of the lesson. Clear pending work on exit, restart, and navigation. Tutorial play leaves saved decks, match preferences and any saved room untouched.

## Acceptance for the build

- From the title, launch the tutorial without creating a match through Setup. Verify the complete lesson through ordinary UI controls, including a drawn card, both scripted replies, the legal card-only markers, the spent card and the settled completion. Exercise both sideways destinations.
- Verify the lesson remains playable after a wrong opening attempt, an unarmed side step, dismissing card details, disarming Rain Boots and an attempt that leaves White in check. Check completion with c2–c3 and with a king move. The check cue must come from the actual position.
- Verify exit during a pending turn, replay, reload, and starting a regular game from completion. Confirm that rapid input or navigation cannot fire a duplicate or stale reply. Keep saved decks, preferences and room resume state intact.
- Verify keyboard and mouse on desktop, emulated touch at 390 px portrait and in compact landscape, and reduced motion. Review the DOM and screenshots in English and Traditional Chinese. Check that the prompt, square and card targets, controls, and focus stay usable on the felt table. Import the Traditional Chinese strings through the translation-sheet tool and run strict i18n and the i18n DOM audit. Play the tutorial on a physical phone at the release gate.
- Before the local build commit, run the existing engine, Solo, Table, Hand, Help and smoke checks, including reduced motion, plus the tutorial's focused browser check. Verify the documented file entry and local HTTP entry. Follow the site's release approval separately.

## Design verification

The shipped engine accepted the opening move, the pawn reply, both armed Rain Boots moves and the bishop reply. The unarmed sideways moves were illegal. For either landing, the bishop gave check and the engine offered five escapes. The king can move from e1 to d1, e2, f1 or f2, and the pawn can block on c3. Each leaves White safe. The existing engine suite also passed. Browser layout and lesson lifecycle need the build to verify.
