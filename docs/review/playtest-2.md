# Playtest 2: automated, both seats (2026-12-11)

Findings were reported first; fix status (2026-12-11) is under **Status after fixes** at the end. This feeds the chaos engine planning (`docs/ideas/chaos.md`).

**How it was played.** Headless Chrome through `tests/audit/cdp.cjs`, 1440×900, at commit `727afcb`. Every move used real mouse input: hand cards, board squares, promotion strip, duel gestures, curtain and dialog buttons. A small in-page bot chose the moves. It preferred the card-only move of any card not yet used. For the world games, one army marched its king and the other side cleared out of the way. Setup used the real setup screen (format, rules and Start buttons). Decks were written as saved drafts, the same way the audits do it. `Math.random` was replaced by a value the script set, which fixed the deck order and let me choose each Chaos die roll. Online seeds were set with `debug` frames.

After each card-only move, a checker written from the card's own text compared the board before and after. That check does not use the engine.

Scripts are in the shared session notes folder (`side-session-notes/local_c1d21f41-…/playtest-2-scripts/`), not in the repo. Screenshots are in `%TEMP%\opencode\playtest-2\` (105 files).

## Results reached

| # | Where | Format / rules | Ending | Both sides read |
|---|---|---|---|---|
| E | Pass & Play | Bullet / Standard | Fool's mate: **Black wins, checkmate** (Pocket Watch played by both seats) | "Black wins · By checkmate" |
| C | Pass & Play | Bullet / Quiet Table | White left to flag: **Black wins on time** (White 0:00, Black 0:52) | "Black wins · On time" |
| A | Pass & Play | Rapid / Standard | 91 plies, 25 cards used. Chaos die 3 (dormant), later 6 (awake). Crown Run played. Treaty in effect: **Black seat wins, checkmate, commanding the White army** | "Black wins · By checkmate · commanding the White army", 1–2 points |
| F | Pass & Play | Blitz / House Rules [Crown Run] | Die 6, Crown Run, king walk: **White wins, Crown Run** (21 plies) | "White wins · Crown Run" |
| B | Pass & Play | Blitz / House Rules [Claim the Throne] | Die 6, Claim the Throne, Ke2-e3-e4: **White wins, Claim the Throne** (11 plies) | "White wins · Claim the Throne" |
| D | Pass & Play | Rapid / House Rules [Trial by Combat] | Duel 1: Nf6xe4 is **defended** (knight falls, White +3). Duel 2: Qxf7 is **won**, giving **White wins, checkmate**, 4–0 | "White wins · By checkmate" |
| P | Pass & Play | Blitz / Standard | Short check of Ashen Foal only (not played to an end) | n/a |
| M1 | Online, local wrangler | Blitz / Standard | Seeded hill draw with die 6: **White wins, Claim the Throne** | Same text on both pages |
| M2 | Online, local | after **rematch, colours swapped** | Joiner's page **reloaded mid-match**, then Return to room (same seat, position and hand). Fool's mate: **Black wins, checkmate** | Same on both |
| M3 | Online, local | rematch, swapped back | Trial by Combat: a defended duel, then a won duel that mates. **White wins, checkmate**, 4–0 | Same on both |
| M4 | Online, local | rematch, swapped | **Black wins by resignation** (White resigned on its own turn), then Leave room | Same on both (but see finding 4) |
| Prod | https://chaosmate.vercel.app, two separate profiles | Blitz / Standard | Room XPCR, fool's mate: **Black wins, checkmate**. Mate shown about 2.7 s after the click, including animation | Same on both (but see finding 4) |

Covered: every format, every table rule, checkmate, both world wins, a duel ending (both duel outcomes), on time, resignation, three online rematches with the colour swap, and a reload mid-match. Local server: no errors, worst `CMTIME` 4 ms over 50 handler lines (local only).

## Findings

Severity: **high** = wrong rules or an exploit; **medium** = blocks or costs a player in normal play; **low** = wrong or unclear copy; **design** = rules behave as coded but matter for chaos planning.

### 1. High: Cold Feet (and Broken Compass) promote a pawn that steps back onto its own first rank
- **Repro (game C):** Bullet / Quiet Table. White's deck is `['compass','leap','vault','relay','boots','retreat']`, so the first draw is Cold Feet. Play 1. Nb1-c3, 1… e5, then 2. Cold Feet b2-b1. The promotion strip opens; choosing the queen leaves a **White queen on b1**. The curtain reads "White played b2 → b1 with Cold Feet. Promoted to a queen".
- **Expected:** a pawn retreating onto its own back rank stays a pawn (or the move is not offered). The text "retreat one empty square" says nothing about promoting. In practice this is a free queen on move 2 (or a knight/rook/bishop).
- **Cause:** promotion is decided by "a pawn landed on rank 1 or 8", with no check of direction:
  - `game.js:67`: `b[j]=k==='p'&&(j<8||j>55)?…`
  - Cold Feet adds a backward step at `game.js:43`, and Broken Compass adds steps in all directions at `game.js:45`.
  - The UI opens the strip at `app/core/session.js:110`, and the server accepts it (`server/src/match.js:443`).
- **Broken Compass:** the same flaw, read from the code. Its backward move was played (h5-h4) but not onto rank 1.
- **Not run:** online play of this move. The server uses the same engine, so it should behave the same.

### 2. Medium: a hovered hand card covers the bottom two ranks and swallows clicks
- **Repro:** Pass & Play at 1440×900, Black to move (board flipped). Click Pocket Watch in the hand, then move the pointer straight up to d8 and click.
- **What happens:** the click lands on the lifted card, which toggles it off (disarmed), and d8 is not selected.
- **Measurements:** while hovered, the card's lift reaches y=581; the board's bottom edge is y=698. `elementFromPoint` on d8, e8 and d7 returns the `hand__slot`. Once the pointer leaves the card, it drops back (top at y=721) and the squares work. Screenshot: `P1-03-armed-hover.png`.
- **Expected:** the board takes clicks once a card is armed; the hover lift should not cover squares.
- **Affected moves:** any move to or from the two ranks nearest the hand, in the card's columns, with a card armed. That includes king moves like Ke2 + Claim the Throne and back-rank pieces such as Moon Ferry, Looking Glass and Silver Anchor targets.
- **Cause:** hover is per slot (`app/ui/hand.js:85-86`), and the lifted face keeps the pointer, so hover never ends while the pointer moves up the card.
- **Why audits miss it:** they click squares without a hover in between. My driver had to move the pointer off the card first.

### 3. Medium: online, Continue after a duel that does not end the game does nothing for 6 s
- **Repro (M3, local server, seeded):** 1. e4 e5 2. Bc4 (Trial by Combat) Nf6 3. Qh5 Nxe4. In the duel, attacker Strike and defender Guard three times, so White holds e4. On both pages the result view shows "Continue". Six clicks over about 4 s did nothing. The dialog closed only on the 6 s timer.
- **Expected:** Continue closes the duel at once, like it does when the duel ends the match.
- **Cause:** the button's handler (`app/screens/moments.js:370`) only finishes the duel when `duel.pending` is set. Online, `settleDuel` returns early for a handoff (`:479`), so `pending` is never set. Only the timer at `:464` closes it.
- **Effect:** the server clock is already running for the next mover while the duel dialog still covers the board.

### 4. Low: the player who stayed is told "You left the room."
- **Repro:** after any online game over (local M4 and production), the other player presses Leave room. The page that stayed shows "Room closed / You left the room."
- **Expected:** "Your friend left the room." The Leave confirm itself promises "Your friend will be told that you left".
- **Cause:** `server/src/match.js:562` `closeRoom('left')` sends reason `left` to **both** seats. The clients map `left` to "You left the room." (`app/screens/moments.js:657`, `app/screens/online.js:29`).
- **Also, by code reading:** the same happens when the creator leaves the lobby.

### 5. Low: after a defended duel the curtain credits the points to the wrong-looking side
- **Where:** game D and M3. The curtain reads "Black played f6 → e4. Lost the duel; the attacker fell · +3 points". The 3 points go to **White** (scores 3–0).
- **Cause:** `app/screens/moments.js:101-103` appends the gain with no owner.
- **Expected:** name who scored, e.g. "+3 points to White".

### 6. Design: Borrowed Banners plus Treaty of Two Crowns gives one seat four plies in a row
- **Game A, plies 32–35:**
  - White plays Borrowed Banners (b2-b4).
  - White then commands the Black army and plays the Treaty (g8-f7).
  - The loan and the treaty cancel, so White moves the White army.
  - Then the Treaty alone reverses control, so White moves the Black army.
- **The curtain:** it says "Pass to White" three times in a row, to the same person.
- **Engine:** this follows the rule "overlapping loans compose" (`game.js:82-83`), so it is not a code bug.
- **Borrowed Banners alone:** it already gives the borrower two plies in a row, then hands the opponent one ply of the borrower's army.
- **Why it matters:** worth deciding on before the chaos engine adds more control-swapping cards.

### 7. Design (code reading, not hit in play): in Trial by Combat you cannot capture a checking piece with a non-king
- **Cause:** `legal()` requires a capture to be safe for **both** duel outcomes (`game.js` `legal`, `safe('defended')`). If the duel is lost, the attacker is removed, the checker stays, and the king is still in check. So that capture is never legal.
- **Effect:** mates are easier in that world, and the card text ("Captures between non-kings open a secret-choice duel") does not say so.

### 8. Low: some move consequences are not shown
- **Ashen Foal (game P):** the curtain says "Captured a pawn · +1 point" but not that a pawn was left on c3.
- **Mating moves:** the mover's own draw and Chaos die roll are never shown. In game E, Black's mating move drew Crown Run and rolled a 6, and only the game-over dialog appears.

### 9. Design: Claim the Throne is fast against a defender who doesn't block
- **Observation:** Ke2-e3-e4 right after playing the card won on ply 11 (game B and online M1).
- **Caveat:** fair as written, but a balance point for the chaos engine.

### 10. Low: the setup mode tiles don't glide; the highlight hides behind the tiles (added at the user's request)
- **Repro:** Setup screen. Click Online, then click Pass & Play again. I captured it frame by frame by pausing the CSS transitions right after the click and stepping their `currentTime` to 0, 60, 120, 180, 260 and 340 ms. Frames are in `%TEMP%\opencode\playtest-2\modes\`. Viewports: 1440×900, 844×390 touch, 390×844 touch, and 1440×900 with reduced motion.
- **What looks wrong (all three motion viewports, both directions):**
  - At t=0 the new tile shows its gold check badge and turns transparent, while the old tile turns opaque again.
  - The gold-framed thumb that carries the selected look is still under the old tile, and it slides **behind** the tiles.
  - So for about 300 ms the old tile has no highlight but its gold-dark bottom edge peeks out. A gold sliver crawls through the 12 px gap between tiles. The new tile is hollow, with a badge but no frame, and its frame wipes in from one edge (`wide-online-t120.png`, `wide-online-t260.png`).
  - In compact landscape the thumb also changes width (221 to 117 px) while hidden. In portrait it travels vertically, with the same effect.
  - It reads as a flash of the old tile going blank, then a late wipe, not a glide. Reduced motion swaps instantly and looks right.
- **Cause:** `CM.motion.glide` was made for segmented buttons, whose unselected buttons are transparent. Here it is attached to the mode tiles (`app/screens/setup.js:192`), which have an opaque fill of their own. Three rules combine:
  - Every button in a glide group sits above the thumb (`app/styles/base.css:110`, tiles `z-index: 1`, thumb `0`).
  - Only the pressed tile is made transparent (`base.css:111`).
  - Unselected tiles keep `background: var(--tile-bg)` (`app/styles/setup.css:57`).
  - So the thumb is only visible where the destination tile already is. The badge and `is-selected` switch instantly as well (`app/screens/setup.js:120-121`), with no transition on the badge or the tile's box-shadow.
- **Leads ruled out:** the ResizeObserver path did not fire during the switch. The only entry was the observer's initial callback, and the group size stayed constant (634×135, 470×70, 358×196). There is no mid-glide jump to `place(false)`, and the thumb settles exactly on the target at every size.
- **Minor, wide only:** the pointer's hover lift (`translateY(-1px)`, `setup.css:106`) leaves the selected tile 1 px above the thumb while hovered.

## Card coverage (27 cards)

"Behaved" means the board after the move matched the card's text, by a checker independent of the engine (A = game A and so on).

| Card | Used | Where (move) | Behaved as its text |
|---|---|---|---|
| Rain Boots | yes | A f2-g2, C a2-b2 | yes |
| Pocket Watch | yes | E g4 and Qh4, A, B, F | yes (+5 s banked; White's Bullet clock ended above 60 s) |
| Cold Feet | yes | A h3-h2, C b2-b1 | **no**: b2-b1 promoted to a queen (finding 1) |
| Leap Year | yes | A a3-a5 | yes |
| Stage Fright | yes | A Nf3-f2 | yes |
| Long Lunch | yes | A e6xg4 | yes |
| Broken Compass | yes | A h5-h4 (backward); a first, discarded run of F also mated with f7-f8 through it | yes as played; same back-rank flaw by code (finding 1) |
| Masquerade | yes | A Bf1-g3 | yes |
| Tiptoe | yes | A Rg1-h2, C Ra8-b7 | yes |
| Trapdoor | yes | A h4-a4 | yes |
| The Bell Tower | yes | A Rh2-f1 | yes |
| Moon Courier | yes | A Nb8-b7, C Nc3-c4 | yes |
| Silk Slippers | yes | A Bc8-b8 | yes |
| Castle Stile | yes | A Ra8-a6, C Rh1-h3 | yes |
| Iron Forehead | yes | A h4xh5 | yes |
| Echoing Hooves | yes | A Ng8-e6, C Ng8-e6 | yes |
| Silver Anchor | yes | A Bg3-g1 | yes |
| Royal Escort | yes | A f7-g6 | yes |
| Moon Ferry | yes | A Nb1-g1 | yes |
| Looking Glass | yes | A Bb8-g8 | yes (quiet; its capture was not exercised) |
| Orbital Crown | yes | A Qf7-d8 | yes |
| Ashen Foal | yes | A Nh3xg5, P Nc3xd5 | yes (pawn left on c3 in P; copy, finding 8) |
| Borrowed Banners | yes | A b2-b4 | yes (next ply moved by the borrower; finding 6) |
| Treaty of Two Crowns | yes | A g8-f7 | yes (control stayed reversed to the end; result names the army) |
| Trial by Combat | yes | D, M3 | yes (both duel outcomes; finding 7) |
| Crown Run | yes | A, F | yes (F won by it) |
| Claim the Throne | yes | A (die 3, dormant), B, M1 | yes (B and M1 won by it) |

**Hand faces:** on first use of each card, the hand face showed its full rule text.

**Chaos die:** a 3 left the card dormant with "The Chaos card stays dormant" (game A). A 6 awoke both hands with "Chaos awakens for both players" (games A, D, F, B and M1/M3). By code (`app/core/session.js` `playable`), once a world is in play the other Chaos cards in hand stay unplayable; game A ended with Claim the Throne still in hand.

## Not covered
- **Online:** only Claim the Throne, Trial by Combat and Pocket Watch were played online, not the rest of the pool. No online flag-fall (time) game. No real network drop, only a reload.
- **Devices and modes:** phone widths, touch, reduced motion, Safari, Firefox and real devices were not tested. Only one viewport (1440×900, headless).
- **Not run:** Looking Glass capturing, en passant after Leap Year, and the Cold Feet promotion online.
- **Driver workarounds** (each hides a symptom real players could hit):
  - It moves the pointer off an armed card before clicking a square (finding 2).
  - The world banner was screenshotted online only. The Pass & Play banner had already left by the time the curtain was dismissed.

## Status after fixes (2026-12-11)
- 1: **kept as a feature** (user). The engine test pins it; rarity to be raised later.
- 2, 3, 4, 5, 10: fixed (see docs/status.md, Playtest 2 fixes). Finding 4 needs a server deploy to reach players.
- 8: Ashen Foal fixed; the mating move's draw stays unshown (no effect after the game ends).
- 6, 7, 9: design items, left for the chaos engine milestone.
