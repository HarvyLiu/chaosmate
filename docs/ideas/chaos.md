# Chaos ideas (not scheduled; discussion notes, 2026-12-10)

Captured while M2 stage 2 (online) was being built. Nothing here is approved for building yet. Each section that changes rules needs a design doc and engine tests before code.

Proposed placement: a "chaos engine" milestone **after M2 online and before Solo**, because a computer opponent must understand every mechanic, and the tutorial should teach settled rules.

## 0. Quick feature: black/white swap (local play)
- A button to swap who plays white and black in local play. Wait until M2 stage 2 lands (it edits `app/core/session.js`; the swap touches session plus setup/table screens).
- Open question: swap colours before the game starts (setup), or flip sides mid-game?

## 1. Rarity rebalance of the existing 27 cards
User: some ranks make no sense, e.g. Masquerade (bishop as knight, Epic) vs The Bell Tower (rook knight jump, Legendary).

First pass, ranked by how much a card can change the position (judgment, not data):

| Card | Now | Proposed | Reason |
|---|---|---|---|
| tower, The Bell Tower | Legendary | Epic | Same kind of card as Masquerade |
| orbit, Orbital Crown | Mythic | Mythic | Queen forks with a knight jump; stays one above |
| feint, Stage Fright | Rare | Normal | Very small effect |
| anchor, Silver Anchor | Epic | Rare | Defensive and narrow |
| escort, Royal Escort | Epic | Rare | Needs a pawn beside its king; no capture |
| ferryman, Moon Ferry | Mythic | Epic | Weaker than Looking Glass, which can capture |
| phoenix, Ashen Foal | Legendary | Mythic | Only works if the knight captures |
| borrow / swap | Legendary | Legendary or Chaos | Most chaotic cards today |

Validate with a playtest that records which card decided each game.

## 2. Split the top rank: Objective vs Chaos
- **Objective**: "how to win" cards (Crown Run, Claim the Throne, new ones below).
- **Chaos**: cards that break the game for both players.

### Pandemonium (Chaos, passive) - user's top idea
From now on, every card either player plays becomes a permanent law for the whole board, for both sides. Example: after Masquerade, every bishop on the board may also move as a knight.
- Engine shape: a list of active laws; legal moves = union of the generators of every active law (each card already has a generator).
- Decide per card: Pocket Watch (+5 s every move forever?), Treaty / Borrowed Banners (controllers flipping repeatedly), Ashen Foal. Exclude, cap, or let them run.

### Trial by Combat, redone as a fighter (user's original intent)
The current secret-choice duel is not what was meant. Intended: a Street Fighter style exchange where damage depends on piece value.
- Health from chess value (pawn 1, knight/bishop 3, rook 5, queen 9) times a factor.
- Each round both players secretly pick **Strike / Guard / Special**. Strike deals value-based damage; Guard reduces damage and beats Special; Special deals double but is punished by Guard.
- Best of N rounds or until one piece is out of health; the loser is removed (the attacker can die).
- Needs its own fight screen; the natural home for the VFX/SFX budget.

### More Chaos / Objective cards
- **Coronation** (Chaos): every bishop on the board becomes a queen. (User's idea; name changed to fit the storybook names.)
- **Pawn Storm** (Objective): promote two pawns, or checkmate.
- **Regicide** (Objective): win by capturing the king; no check rule (changes legality; most engine tests).
- **Last Stand** (Objective): capture all enemy pawns, or checkmate.

## 3. Wild mechanics: one foundation
Most ideas share one engine system: **statuses on pieces and squares, with a duration**. Build it once; then each card is cheap.

| Idea | Mechanic | Hard part |
|---|---|---|
| King's shotgun, 5 rounds | Timed piece status: capture in a straight line up to 2 squares | Check detection must know it |
| Shield | Cannot be captured for N turns | Not on kings, or checkmate breaks |
| Taunt | Enemy must capture this piece if able | Escaping check still comes first |
| Mines | Hidden square marker; a piece entering is destroyed | Hidden info: curtain hides it locally, server hides it online; king rule |
| Kill streak | Two captures in two turns: piece goes up a tier (pawn, minor, rook, queen) | Needs move history |
| Merging | Two friendly pieces become one with both move sets | Biggest: new piece types, new chessman art, many move-rule combinations |

**Invariant for everything:** each effect must keep check and checkmate correct, because that is how the game ends.

## 4. Card economy: "normal move plus effect"
The engine rule is "each card is an alternate move, never a free extra turn". Pocket Watch is the precedent for a normal move plus a side effect. It adds draw / summon / return without changing turn flow.

| Card | Rank | Text |
|---|---|---|
| Second Post | Normal | Make a normal move and draw a card. |
| Lost & Found | Rare | Make a normal move and shuffle one of your used cards back into your deck. |
| Pickpocket | Epic | Make a normal move; your opponent discards a random card. |
| Drummer Boy | Epic | Make a normal move, then place a pawn on an empty square of your second rank. |
| Forgery | Mythic | Play the card your opponent used last, as yours. |
| Understudy | Rare | Swap two of your adjacent non-king pieces. |
| Rope Bridge | Rare | A rook may pass through one friendly piece. |
| Royal Holiday | Mythic | Your king may jump as a knight, not into check. |

## 5. Other improvements (from playtest 1)
1. VFX/SFX scaled by rarity; a world-wide effect when a Chaos card changes the rules. Presentation only.
2. Mana only after the move-plus-effect batch: it becomes interesting once some cards are not moves, so two can be played in one turn. Until then, cost-by-rank does the same job.
3. Smaller: played-card log, rematch button, preset starter decks.

## 6. Card info button: explain, don't repeat
User: the info button in the deck builder only repeats the card text, which makes it pointless. It should give an example or explain the card more thoroughly.
- Today `inspect()` in `app/screens/collection.js` shows the full card plus a copy count; the hand's inspect dialog (`CM.inspect`) is the same.
- Proposal: a "How it plays" entry per card in a UI-only data file (e.g. `app/ui/card-help.js`), so `game.js` and the online server are untouched. Each entry has:
  1. **Plain explanation** of why the card matters (e.g. Masquerade: a bishop is stuck on one colour forever; this jump lands on the other colour).
  2. **Fine print**: can it capture, can it jump pieces, does it work while in check, what happens with Pandemonium later.
  3. **A worked example on a small board**: a mini board using the real `chessman()` pieces, showing before and after with the dashed path and gold diamond (animated; static under reduced motion).
- Show the same help in the in-match inspect dialog too.
- Wait until M2 stage 2 lands (shared working tree; its runs execute the collection audits).

## Online note
The M2 server wraps `game.js` in a generated module and keeps the full state, so every new card or rule means rebuilding and redeploying the server. Hand/deck cards (Pickpocket, Lost & Found) and hidden squares (mines) must stay hidden in what the server sends each player.
