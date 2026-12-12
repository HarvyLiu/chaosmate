# Cards v2: new cards, the Jester rank, categories and "How it plays" (design, 2026-12-12)

Status: **approved by the user on 2026-12-12** (design, mockup and the Jester look). No game code yet; each build stage starts with the workflow question. Mockup: `docs/review/card-help-mockup.html` (serve the repo over http and open it, or open the file directly).

Inputs: the user's friends' ideas (status cards, a rank outside the ladder, the pawn and queen examples, then a plague and a dragon), `docs/ideas/chaos.md` sections 2, 3 and 6, `docs/design/chaos-engine.md` section 7 (the stage 5 status direction), and the card list in `game.js` (35 cards).

## 0. Decisions

**User (2026-12-12):**
| # | Question | Answer |
|---|---|---|
| U1 | Name of the rank outside the ladder | **Jester** |
| U2 | Love Potion's king twist (checkmate ends the game, so it can't trigger on mate) | **Defect on check**: if the charmed queen gives check, she and every piece she won switch to the opponent |
| U3 | Categories | **Six**: Movement, Status, Board, Hand, Tempo, Worlds |
| U4 | Jester members | Love Potion, Changeling, plus two new ideas: a plague and a dragon. Ugly Duckling stays a ranked card (Epic). Borrowed Banners and Treaty stay Legendary. |

**Decisions I made** (open to change at approval):
- **Ugly Duckling replaces Kill Streak** from the stage 5 list. They are the same idea (captures raise a piece); the friends' version is concrete and more fun.
- **Card names** follow the storybook style: Tin Soldier (Shield), Red Cloak (Taunt), Blunderbuss (King's Shotgun), Snare (Mines), Plague Rat (the virus), Here Be Dragons (the dragon; the piece is called Dragon).
- **Status cards are moves**, like every card: the card moves the piece that receives the status (or makes a normal move, then marks). This keeps "each card is an alternate move, never a free extra turn".
- **Categories live in UI data**, not in `game.js`. The engine and server never need them.
- **Demos run on the real engine** where the card exists (section 4.4), so a help animation can never show an illegal move.
- **Build order:** the help (UI-only) first, because it needs no server deploy; the status layer and its cards next (already stage 5); Here Be Dragons last, because it adds a piece type.

## 1. The Jester rank

**What it means.** A Jester card's outcome is not fully yours to control: a random result, or a cost that can turn on you. It is not above or below any rank. In a court the jester stands outside the order of precedence, which is the rule here.

**Rules:**
- **Never a law.** Pandemonium never adds a Jester card to `s.laws`, and Unhinged never gives one a slot. Today that is already true by construction: `LAWFUL` keeps ranks below 5 only, and `SLOT` lists no Jester card. The build adds a test so a later edit can't change it.
- **Never compared.** The only rank comparison in the rules is Unhinged's slot rule, which Jester cards never enter. Deck quotas count Jester as its own bucket.
- **One copy per card** (like Legendary and Chaos). Quota: 1 card in decks up to 10, 2 from 15 (Rapid row `2`, scaled above 18 like the rest). Playtest 3 will tell whether that's right.
- **Allowed in every preset** (Full Table, Chaos, Unhinged).

**Engine fit.** `ranks` gets a seventh entry, `'Jester'`, index 6. Places that compare rank numbers and must be checked in the build:
| Where | Today | Change |
|---|---|---|
| `game.js` `LAWFUL` | `rank < 5` | unchanged (6 is excluded), plus an explicit `!== 6` for clarity |
| `game.js` `WORLDS`, `cardReady`, `duelOpens` | `=== 5` | unchanged |
| `decks.js` `pool()` Chaos preset | `rank < 5` | must become `rank !== 5`, or Jester disappears from Chaos decks |
| `decks.js` `cap` | `rank >= 4` gives 1 | unchanged (6 gives 1) |
| `decks.js` `LIMITS` | 6 columns | add a 7th: Bullet 1, Blitz 1, Rapid 2 |
| `card.js` `RARITY` | 6 names | add `'jester'` |
| collection chips, quota list, hand gems, law strip gems | 6 ranks | 7; audits hard-code these counts |

**Look.** A Jester band is two-tone harlequin diamonds (crimson `#c2415a` and ink-violet `#3b2a4a`) instead of one rarity colour; the gem is a cream diamond with a small "?" cut. Shown in the mockup. This is a new look element, so it waits for your approval.

## 2. New cards

Nine new cards (44 in all). Every text is at most 92 characters (counted with Node).

| Card | Rank | Category | Text (chars) | Needs |
|---|---|---|---|---|
| Tin Soldier | Rare | Status | Move a non-king piece. It can't be captured during your opponent's next two turns. (82) | status layer |
| Red Cloak | Epic | Status | Move a non-king piece. Next turn, if your opponent can capture it, they must. (77) | status layer, forced-move rule |
| Ugly Duckling | Epic | Status | Move a pawn. Once it has made two captures, it becomes a random piece, never a king. (84) | status layer, random effect |
| Blunderbuss | Mythic | Status | Move your king. For 5 turns it may also capture two squares away in a straight line. (84) | status layer, `threat()` |
| Snare | Mythic | Status | Make a normal move, then hide a snare in your half. An enemy non-king that steps on it dies. (92) | status layer, **hidden info**, pick phase |
| Love Potion | Jester | Status | Move your queen. For 5 turns, an enemy she ends beside joins you. If she checks, all defect. (91) | status layer, **side change**, pick phase |
| Plague Rat | Jester | Status | Infect your pawn, knight or rook and move it. Neighbours catch it; the sick die in 3 turns. (91) | status layer, end-of-ply step |
| Changeling | Jester | Board | Make a normal move, then a random piece of yours and one of theirs swap places. No kings. (89) | random effect |
| Here Be Dragons | Jester | Board | Lose a bishop; your knights fuse into a Dragon that burns pawns. Enemy pawns gain Cold Feet. (92) | **new piece type**, side-scoped law, pick phase, rook fireballs |

**Shared definitions** (all new cards):
- A **turn** is one of the card owner's turns. "For 5 turns" counts the turn the card is played as turn 1, so the status ends after the owner's fifth move. Stored as plies in `s.status[].plies` (section 7 of the engine design: `{kind, at, owner, plies}`).
- **Statuses travel with their piece** (`advance` moves them) and vanish when it is captured or dies.
- A **pick phase** is the Drummer Boy `place` phase generalised: after the move the mover picks a square from a list the engine gives (`picks()`, like `placements()`). The clock runs. Online the square rides in the move message as today's `place` does. Randomly timed-out turns pick at random, like Drummer Boy.
- **Check invariant** (unchanged): after every ply the mover's king is not in check. Every effect below is part of the move, so `legal()` simulates it and rejects moves whose effect would expose the mover's king.
- All new cards are **public** online except Snare.

### 2.1 Tin Soldier (Rare, Status): shield
- **Rule:** the card moves a non-king piece normally (any legal move, captures allowed). That piece gets `shield` for the opponent's next two turns (4 plies). A shielded piece can't be captured, by a move, a law, a duel or a Blunderbuss shot.
- **Check-safety:** never on kings, so checkmate is untouched. A shielded piece can still give check and still blocks.
- **Engine:** `targets()` skips a shielded target square when building captures, also in `attack` mode, so `threat()` agrees.

### 2.2 Red Cloak (Epic, Status): taunt
- **Rule:** the card moves a non-king piece normally. On the opponent's next turn, if any of their legal moves captures that piece, they must play one of those captures (any piece, any card).
- **Check-safety:** getting out of check comes first: `legal()` keeps its filter, then, if any surviving move captures the cloaked piece, only those remain. If none does, every legal move stands. A forced capture can't make mate wrong, because the set of legal moves is a subset that is empty only when the full set is empty.
- **Engine:** one filter at the end of `legal()`; `ending()` must use the same filtered set (it does if it calls `legal()`).

### 2.3 Ugly Duckling (Epic, Status): the friends' pawn
- **Rule:** the card moves a pawn normally. The pawn gets `duckling` with a counter at 0; its captures add 1 (the card's own move counts if it captures). At 2 it becomes a random knight, bishop, rook or queen on its square, at once. A normal promotion first clears the status.
- **Random:** chosen in `applyEffects` (server online), result public.
- **Check-safety:** the piece stays on its square, so it can't expose its own king; the new piece may give check, as any promotion can.

### 2.4 Blunderbuss (Mythic, Status): King's Shotgun
- **Rule:** the card moves your king normally (not castling). For 5 turns your king may also capture an enemy piece exactly two squares away in a straight line (orthogonal or diagonal) when the square between is empty. Not into check.
- **Check-safety:** `threat()` must include the extra reach, because it decides which squares the enemy king may enter. Two kings can never be two squares apart with an empty middle if the shot would capture a king, so the shot never targets a king (kings are excluded explicitly anyway).

### 2.5 Snare (Mythic, Status): mines, **hidden information**
- **Rule:** make a normal move, then pick an empty square in your half (ranks 1 to 4 for White) for a hidden snare. An enemy non-king that ends a move on it is removed (its move still happened, so a capture it made stands). An enemy king that steps on it clears it. Your own pieces pass over and stand on it harmlessly. One snare per card; snares last until sprung.
- **The open question from stage 5, answered:** a snare does not spring if springing would leave the mover's king in check (the removed piece was blocking). Nothing happens and the snare stays. `legal()` never looks at snares, so the list of legal moves leaks nothing; the mover sees no difference between "no snare" and "a snare that held". The owner sees it held.
- **Hidden info:** the snare square is in `s.status` with `owner`. `server/src/view.js` strips the other seat's snares from every update, from `lastMove.effects` and from events. Pass & Play: the board shows snares only while the owner's hand is up (behind the handoff curtain). A sprung snare becomes public in the `effect` event. Tests: a `view.test.mjs` case per seat, and an online e2e frame audit that no frame to the other seat holds the square.

### 2.6 Love Potion (Jester, Status): the friends' queen
- **Rule:** the card moves your queen normally. She is `charmed` for 5 turns. Whenever she ends a move (this one included) beside enemy pieces that are not a king or queen, you pick one of them and it switches to your side (a `follower`). **If she gives check while charmed, she and all her followers switch to the opponent** (statuses end). When the 5 turns pass, followers stay yours.
- **Check-safety:**
  - Converting an enemy piece can't expose your king (an attacker leaves their side) and may put their king in check (fine, like a discovered check).
  - Defection is part of the checking move. If, after the switch, your king is attacked (by the queen or a follower), the move is illegal. So she can only give check when the switch leaves you safe.
  - A discovered check by another piece is not her check, so no defection.
- **Engine:** a new board operation, changing a piece's side (`b[i]` case flip), with its statuses. `ending()` must see the picked conversion, so the pick runs before the end check, as Drummer Boy's place does.

### 2.7 Plague Rat (Jester, Status): the friends' virus
*Changed by the user on 2026-12-12: the rat infects one of your own pieces, which you then carry into the enemy. Before, the mover infected any piece after a normal move.*
- **Rule:** play it on one of your own pawns, knights or rooks. That piece is infected and makes a normal move (captures allowed); the spread runs from where it lands. So the carrier is a plague you aim: walk it into their pawn chain, but a careless move infects your own army, and an unlucky game leaves only bishops, queens and kings standing. Kings, bishops and queens are immune ("holy"). No pick phase: the infected piece is the moved piece. At the end of every ply, in this order:
  1. every infected piece counts down one ply; a piece reaching 0 dies (removed; nobody gets material credit);
  2. every pawn, knight or rook beside (8 neighbours) a surviving infected piece becomes infected with a fresh count.
  A fresh infection lasts 6 plies: 3 turns of each side.
- **Check-safety:** all of this is deterministic and runs inside `resolveMove`, so `legal()` sees it. A death that would expose the mover's king makes that move illegal; a death that exposes the opponent's king puts them in check, like a discovered check. If a due death leaves the mover with no legal move, that is mate or stalemate by the plague, which is correct by the normal rules.
- **Tuning knob for the stage:** spreading every ply is fast (a pawn chain falls in about 3 turns). If playtests find it too fast, spread only at the end of each full round.

### 2.8 Changeling (Jester, Board)
- **Rule:** make a normal move, then a random non-king piece of yours and a random non-king piece of theirs swap squares (each keeps its side). A pawn is never swapped onto an end rank.
- **Random and check-safety:** `applyEffects` draws uniformly from the pairs that leave the mover's king safe. The card is playable with a move only if some pair is safe after it, so legality does not depend on the roll. The swap may give check or even mate; `ending()` runs after effects.
- **Engine note:** `legal()` must then know about the pair set, as Drummer Boy's legality knows about placements.

### 2.9 Here Be Dragons (Jester, Board): the friends' dragon, **new piece type**
- **Rule:** play it on one of your two knights. That knight makes a normal knight move and becomes a **Dragon**; your other knight and one of your bishops (you pick, if you have two) are removed. Needs both knights and a bishop.
- **The Dragon** moves and captures like a knight. As its move it may instead **burn** an enemy pawn a knight's jump away: the pawn is removed and the Dragon stays.
- **Hard to kill** (user, 2026-12-12): a fresh Dragon can be captured only by a knight. Each **fireball** that hits it adds a scorch mark; with two marks any piece can capture it.
- **Fireballs** (user, 2026-12-12): while a Dragon is on the board, the other side's rooks gain a fireball. A fireball is the rook's whole move: aimed along the rook's line (orthogonal, every square between empty) at the enemy Dragon, and only at a Dragon. The rook stays where it is and the Dragon gets one scorch mark (at most two; marks never fade). Decisions I made, open to change: only the Dragon's opponent fires (a side never burns its own Dragon); the line must be clear, like a rook capture; a fireball is a normal move of the rook, so it needs no card, is not a law and can't be played as a card's move; a fireball never gives check by itself.
- **Check-safety for the Dragon:** while it has fewer than two marks, a king or any non-knight can't capture it, so a Dragon check can only be answered by a knight capture, a block (impossible against a knight jump) or a king move. `threat()` is unchanged (the Dragon attacks like a knight); `targets()` drops non-knight captures of a Dragon with fewer than two marks. A fireball removes nothing, so it can't expose the mover's king.
- **The curse:** while your Dragon is on the board, every enemy pawn has Cold Feet (may step back one empty square). That includes Cold Feet's home-rank promotion (`tests/engine.cjs` line 21, user's ruling of 2026-12-11), so the curse can hand the opponent a queen. It is a side-scoped law computed from the board (an enemy Dragon exists), not stored in `s.laws`, and it ends when the Dragon is captured.
- **Check-safety:** removing your own knight and bishop can expose your king, so `legal()` simulates the removal (the bishop pick offers only safe bishops). Burning removes an enemy pawn, which can't expose your king, and resolves a pawn check.
- **What it costs to build** (flag): a new piece letter (`d`/`D`) through `targets()`, `threat()`, notation, `chessman()` art, the board view, `server/src/view.js` validation, the fighter's `HEALTH` (proposal 15), promotion lists (never promote to a Dragon), Understudy, Ugly Duckling, Changeling, FX and every audit with piece lists. Merging was parked in M3; this is a narrow version (one recipe, one new piece). Balance flag: you give up about 6 points of material (a bishop and a knight) for a knight that snipes pawns; playtest before tuning.

### 2.10 Flags summary
| Flag | Cards |
|---|---|
| Needs the status layer (stage 5) | Tin Soldier, Red Cloak, Ugly Duckling, Blunderbuss, Snare, Love Potion, Plague Rat |
| New mechanic beyond statuses | Red Cloak (forced capture filter), Love Potion (side change), Plague Rat (end-of-ply step), Here Be Dragons (new piece, side-scoped law, rook fireballs, knight-only capture until scorched twice), pick phase (Snare, Love Potion, Here Be Dragons) |
| Hidden information online | **Snare** only. The random results (Ugly Duckling, Changeling) are made by the server and public. |
| Engine hash change, server tests, redeploy with your yes | all nine |
| CPU risk (Workers 10 ms) | Plague Rat and Love Potion make `legal()` simulate more; Blunderbuss and statuses grow `threat()`. Measure with the int CPU case, as stage 2 did. |

## 3. Categories

Rank says how strong a card is. **Category says what kind of thing it does.** Each card has exactly one, assigned by the first rule that fits:

| Category | Rule | Count |
|---|---|---|
| **Worlds** | rank Chaos (world cards) | 4 |
| **Hand** | its effect touches hands, decks or used piles | 3 |
| **Tempo** | it changes time or who controls which army | 3 |
| **Status** | it leaves a lasting mark on a piece or square | 7 |
| **Board** | it adds, removes, fuses or swaps pieces beyond the move | 4 |
| **Movement** | it gives a piece a new way to move (every Pandemonium-lawful card) | 23 |

Full list (44):

| Category | Cards |
|---|---|
| Movement (23) | Rain Boots N, Tiptoe N, Moon Courier N, Silk Slippers N, Cold Feet R, Leap Year R, Stage Fright R, Long Lunch R, Castle Stile R, Iron Forehead R, Understudy R, Rope Bridge R, Masquerade E, Echoing Hooves E, Silver Anchor E, Royal Escort E, Broken Compass M, Trapdoor M, Moon Ferry M, Looking Glass M, Orbital Crown M, Royal Holiday M, The Bell Tower L |
| Status (7) | Tin Soldier R, Red Cloak E, Ugly Duckling E, Blunderbuss M, Snare M, Love Potion J, Plague Rat J |
| Board (4) | Drummer Boy E, Ashen Foal L, Changeling J, Here Be Dragons J |
| Hand (3) | Second Post N, Lost and Found R, Pickpocket E |
| Tempo (3) | Pocket Watch N, Borrowed Banners L, Treaty of Two Crowns L |
| Worlds (4) | Trial by Combat C, Crown Run C, Claim the Throne C, Pandemonium C |

(N Normal, R Rare, E Epic, M Mythic, L Legendary, C Chaos, J Jester.)

Notes: Understudy is Movement because it is a law and its swap is the move. Ashen Foal is a law under Unhinged, but what it does is add a pawn, so it is Board. Drummer Boy is Board, not Hand.

**Movement is big (23).** In the deck builder, choosing Movement shows a second, smaller row of piece icons (pawn, knight, bishop, rook, queen, king, any) from `SLOT`, which already records each move card's piece. That reuses data the engine has; the icons are the real `chessman()` pieces.

**Deck builder filter** (mockup, top section):
- A second chip row, "Kind", under the rarity chips, with the same `CM.motion.glide` thumb: All, Movement, Status, Board, Hand, Tempo, Worlds. Each chip has a small line icon (arrow, ring, square, fan of cards, hourglass, globe).
- Rarity and kind combine (AND). Search still matches name and rule text.
- Empty state: "No Epic Hand cards." built from both filters.
- The category also appears in the info panel header (rank gem and kind icon) and in the hand's inspect dialog.
- Compact landscape: the Kind row collapses to one "Kind" button that opens a popover, so the chip row doesn't wrap.

**Data:** `app/ui/card-help.js` holds `CM.cardHelp = {id: {kind, why, fine, demo}}`. An audit check fails if any `cards` key lacks an entry or has a kind outside the six.

## 4. "How it plays"

### 4.1 Where it shows
- The deck builder's info button (today `inspect()` in `collection.js`) and the in-match inspect dialog (`CM.inspect` in `hand.js`). Both call one function, `CM.cardHelp.panel(id, opts)`, which returns the dialog body.
- The online server does not change for the help. `card-help.js` only reads `game.js` (for engine-backed demos).

### 4.2 Panel layout (mockup)
- **Wide (≥ 720 px):** the full card on the left (240 px); on the right, top to bottom: the kind and rank line, the **mini board** (about 260 px) with a one-line caption under it that changes per step, **Why it matters** (one or two sentences), **Fine print** (three to five short rows, each with an icon: captures, check, worlds and laws, special cases).
- **Phone (390 px):** the card shrinks to a compact header (small card, name, rank and kind), then the mini board full width, then the text. The dialog scrolls.
- Controls on the board: replay and pause, and step dots. Tapping the board pauses or resumes.
- Deck builder actions (add, remove copies) stay at the bottom as today.

### 4.3 The mini-board player (`CM.miniBoard`)
- `CM.miniBoard.mount(host, demo, {reduced})` returns `{play, pause, destroy}`. One instance per open panel; it stops when the dialog closes or the tab is hidden.
- It draws a crop of the board (3 x 3 up to 8 x 8; most demos 5 x 5) with the real board colours and `chessman()` pieces, file and rank letters on the edge, and the game's own marks: gold target diamond, dashed path, last-move tint, and the new status badges.
- **Demo format** (declarative, in `card-help.js`):
  ```js
  mask: {crop: 'b1:f5', pov: 'White', board: {c1: 'B', d2: 'P', e2: 'P', b2: 'P', e1: 'K', c4: 'n'},
         steps: [{play: 'mask'}, {pick: 'c1'}, {move: ['c1', 'd3'], say: 'A bishop jumps like a knight...'},
                 {wait: 900}, {say: '...and lands on the other colour.'}]}
  ```
  Step kinds: `play` (the card flies onto the board and fades), `pick` (selects a piece and shows its card targets), `move` (from, to; optional `promo`), `place` / `target` (a picked square), `status` (adds a badge), `effect` (draw, discard, return, burn, convert, die, spring), `hand` (a small hand strip for Hand cards), `say` (caption), `wait`.
- **Loop:** about 4 to 6 seconds, a 1.2 s rest on the final position, then a quick fade back to the start. Every timing uses the existing motion tokens (`--dur-glide`, `--ease-glide`).
- **Reduced motion:** no loop. Two still boards side by side, "Before" (with the path and target diamond) and "After", and all captions as a short numbered list.
- **Accessibility:** the board is `role="img"` with an `aria-label` that reads the captions in order; the player never steals focus.
- **Cost:** DOM plus WAAPI (transform and opacity only), as the table's FLIP motion does; nothing runs while the panel is closed.

### 4.4 Honest demos
- For cards that exist in `game.js`, `move` steps run through the real engine: the player builds a full 8 x 8 state from the demo, asks `legal(s, i, card)` for the targets it draws, and applies `resolveMove` (and `applyEffects` with a seeded random) for the after board. A demo that becomes illegal after a rules change shows an error in development and fails a check.
- New check `tests/audit/help.cjs` (Node, no browser needed for the rules part): every card has help, every kind is valid, every demo's moves are legal, and every caption is at most 90 characters. A browser part renders each panel at 390 px and desktop and checks nothing overflows.
- It already caught one in the mockup: the first Masquerade board had the black knight checking the white king, so `legal()` allowed only the capture and the other three jumps had no diamonds. The demo was fixed by moving the king.
- Cards not yet in the engine (the nine new ones until their stage) use scripted `set` steps; their demos switch to engine steps when the card is built.

### 4.5 Help for every card

Short form: **Why** (the panel's "Why it matters") · **Fine** (fine print rows) · **Demo**. Rules common to every move card are one fine-print row, "Like any move, it can't leave your king in check, so in check it only helps if it gets you out", shown as "Works in check: only to escape".

#### Movement
- **Rain Boots** (N). Why: a pawn blocked head-on is stuck; stepping sideways frees it and can open a file for your rook. Fine: empty square only, no capture; no en passant against it; law under Pandemonium (every pawn, both sides); Unhinged pawn slot. Demo: White e4 blocked by e5 slides to d4; the rook on e1 now sees the e-file.
- **Tiptoe** (N). Why: rooks can't change diagonal; one quiet diagonal step gets a rook out of a corner or off a pinned line. Fine: empty square only, no capture; law; rook slot. Demo: a rook boxed in at h1 steps to g2.
- **Moon Courier** (N). Why: a knight can never step to the square in front of it; this nudge reaches it. Fine: empty square only, no capture; law; knight slot. Demo: knight c3 steps to c4 to block a check on the file.
- **Silk Slippers** (N). Why: a bishop moving one square sideways changes colour, which no bishop can normally do. Fine: empty square, no capture; law; bishop slot. Demo: bishop on light d3 slips to dark e3 and now eyes a different diagonal.
- **Cold Feet** (R). Why: pawns can never go back; this rescues one from attack. Fine: empty square, no capture; **a pawn stepping back onto your own home rank promotes** (intended chaos); law; pawn slot. Demo: a white pawn on b2 steps to an empty b1 and becomes a queen.
- **Leap Year** (R). Why: a pawn jumps two squares from anywhere, even over a piece, to race or to block. Fine: lands on an empty square, never captures; jumps over anything; if the square passed is empty it can be taken en passant; can promote; law; pawn slot. Demo: a pawn on f5 jumps the blocker on f6 to f7.
- **Stage Fright** (R). Why: a knight that jumped in too deep can step straight back. Fine: one empty square straight back, no capture; law; knight slot. Demo: an attacked knight on e5 steps back to e4.
- **Long Lunch** (R). Why: a pawn captures two squares diagonally, surprising pieces that thought they were safe. Fine: captures only; the square passed must be empty; law; pawn slot. Demo: pawn d4 takes a knight on f6 over an empty e5.
- **Castle Stile** (R). Why: a rook vaults an adjacent piece, either colour, to the empty square behind it. Fine: no capture; only an adjacent piece and the very next square; law; rook slot. Demo: rook a1 vaults its own a2 pawn to a3.
- **Iron Forehead** (R). Why: pawns never capture straight ahead; this one does, and breaks a locked pawn chain. Fine: one square ahead, capture only; law; pawn slot. Demo: e4 takes e5 head-on.
- **Understudy** (R). Why: swap two neighbours to get a defender in place or a piece out of a pin in one move. Fine: two adjacent pieces of yours, never your king; a pawn never lands on an end rank; no capture; law (any piece). Demo: knight and bishop trade places beside the king.
- **Rope Bridge** (R). Why: a rook slides through one of your own pieces as if it weren't there. Fine: passes one friendly piece only, then stops at the first piece after it (capturing an enemy there); law; rook slot. Demo: rook a1 crosses its own a2 pawn to take on a6.
- **Masquerade** (E). Why: a bishop is stuck on one colour forever; this knight jump lands it on the other colour, even over a wall of pawns. Fine: a full knight jump, can capture; law; bishop slot. Demo: (mockup) the c1 bishop jumps to d3, then the caption marks the colour change.
- **Echoing Hooves** (E). Why: a knight jumps two squares diagonally, a square no knight can reach. Fine: jumps over anything; can capture; law; knight slot. Demo: knight d4 takes a rook on f6.
- **Silver Anchor** (E). Why: a bishop drops straight back two squares to defend, which no bishop can do. Fine: empty square, no capture, jumps the square between; law; bishop slot. Demo: bishop on e5 drops to e3 to guard.
- **Royal Escort** (E). Why: a pawn beside its king steps diagonally without capturing, to plug a hole. Fine: the pawn must touch its king (diagonals count); empty square; can promote; law; pawn slot. Demo: f2 steps to g3 beside the king.
- **Broken Compass** (M). Why: one pawn becomes a little king for a move: any direction, moving or capturing. Fine: one square any way, can capture; home-rank promotion as Cold Feet; law; pawn slot. Demo: pawn e4 captures backward on d3.
- **Trapdoor** (M). Why: a piece on the a- or h-file drops through to the other edge of its rank. Fine: any non-king; the far square must be empty; no capture; ignores everything between; law (any piece). Demo: a rook on a4 appears on h4.
- **Moon Ferry** (M). Why: a knight crosses to the mirror file of its rank in one move. Fine: the file is reflected (b becomes g); empty square only; law; knight slot. Demo: knight b1 ferries to g1.
- **Looking Glass** (M). Why: a bishop crosses to the mirror file of its rank, and may capture there. Fine: reflected file; ignores pieces between; can capture; law; bishop slot. Demo: bishop c4 takes a knight on f4.
- **Orbital Crown** (M). Why: the queen gains the knight's jump, the one move she lacks, so she forks from anywhere. Fine: can capture; law; queen slot. Demo: queen d1 jumps to c3 forking king and rook.
- **Royal Holiday** (M). Why: your king escapes by a knight's jump, out of a net no king could leave. Fine: can capture; never into check; law; king slot. Demo: a boxed king on g1 jumps to f3.
- **The Bell Tower** (L). Why: a rook gains the knight's jump for one move, reaching squares no rook ever reaches. Fine: can capture; law; rook slot. Demo: rook a1 jumps to b3, forking.

#### Status
- **Tin Soldier** (R). Why: protect the piece your plan needs for two of their turns. Fine: not on kings; the piece still blocks and gives check; it can't be captured at all, including by duel or Blunderbuss; never a law. Demo: the shielded knight sits in front of an attacking queen; the queen's capture squares skip it.
- **Red Cloak** (E). Why: force your opponent to take bait, pulling a piece off defence. Fine: they must capture it if any legal move can; escaping check comes first; never a law. Demo: a cloaked bishop is taken by the rook, and the back rank opens.
- **Ugly Duckling** (E). Why: a lowly pawn grows into a random piece after two captures. Fine: the card's own capture counts; random knight, bishop, rook or queen; a normal promotion first ends it; never a law. Demo: two captures, then a puff and a rook.
- **Blunderbuss** (M). Why: for 5 turns your king shoots two squares in a line, so attackers must keep their distance. Fine: only with the square between empty; never into check; the reach counts as attack (it guards squares); never a law. Demo: king on e1 shoots a knight on e3.
- **Snare** (M). Why: a hidden trap your opponent can't see. Fine: your half only; enemy non-kings die on it; a king clears it; your pieces are safe on it; it doesn't spring if that would expose their own king; never a law; hidden online. Demo: snare hidden on d3 (shown only on your view), an enemy knight lands, it's gone.
- **Love Potion** (J). Why: your queen wins pieces by standing beside them, but if she gives check she falls for the king and takes them all to the other side. Fine: one enemy (not king or queen) per move, your pick; 5 turns; a check that would expose your king after the switch is illegal; discovered checks by others don't count; never a law. Demo: (mockup) she wins a knight, then checks and everything changes colour.
- **Plague Rat** (J). Why: infect one of your own pieces and march it into their army; a careless step infects yours instead. Fine: only your own pawn, knight or rook carries it, and it is the piece that moves; kings, bishops and queens are immune; spreads to neighbours (both sides) each ply; dies 3 turns after catching it; deaths are part of the move, so a move whose plague death exposes your king is illegal; never a law. Demo: your knight is infected, jumps into their pawn chain, the chain catches it, the pawns fall. (The mockup still shows the old version.)

#### Board
- **Drummer Boy** (E). Why: a free pawn on your second rank, to plug a hole or block a check. Fine: you pick the square; in check only blocking squares; the pawn can give check; never a law. Demo: a pawn appears on f2, blocking a bishop check.
- **Ashen Foal** (L). Why: a knight that captures leaves a pawn behind where it started. Fine: only if the knight wins the capture (a won duel counts); not on rank 1 or 8; Unhinged knight slot, not a Pandemonium law. Demo: knight takes on e5 and a pawn rises on d3.
- **Changeling** (J). Why: one of your pieces and one of theirs trade places at random. Fine: no kings; a pawn never lands on an end rank; only swaps that keep your king safe; can give check or mate; never a law. Demo: your knight and their rook swap.
- **Here Be Dragons** (J). Why: fuse your knights into a Dragon that burns pawns from afar, but their pawns learn to run backwards. Fine: costs your other knight and a bishop; the Dragon moves like a knight; burning a pawn a knight's jump away is its move; only a knight can capture it until it has taken two fireballs; while it lives their pawns have Cold Feet, home-rank promotion included, and their rooks can throw fireballs at it along a clear line (the rook stays put); never a law. Demo: two knights fuse, the Dragon burns a pawn, an enemy rook scorches it twice, then a bishop takes it.

#### Hand
- **Second Post** (N). Why: a normal move plus a card: pure value. Fine: any normal move; with an empty deck you draw nothing; online your opponent sees that you drew, not what; never a law. Demo: (mockup) a pawn move, then a card slides into the hand.
- **Lost and Found** (R). Why: get back a card you already used. Fine: a random used card (not this one) is shuffled into your deck; needs at least one other used card; never a law. Demo: a used card flies from the pile into the deck.
- **Pickpocket** (E). Why: your opponent loses a random card from their hand. Fine: random; it goes face up to their used pile; with an empty hand nothing happens; never a law. Demo: a card leaves their hand face up.

#### Tempo
- **Pocket Watch** (N). Why: buy time while still playing a move. Fine: Standard: +5 s on your next turn only; Classic: +5 s on your clock at once; never a law. Demo: a move, then the clock gains a "+5 s next turn" pill.
- **Borrowed Banners** (L). Why: for two plies each player moves the other's army. Fine: waits while a loan runs and if you also made the previous ply; checkmate rules apply to each army; never a law. Demo: White moves a black piece, then Black moves a white one.
- **Treaty of Two Crowns** (L). Why: from now on you play the other army. Fine: ends a running loan; waits if you made the previous ply; checkmate still wins; never a law. Demo: the board turns, armies swap hands.

#### Worlds
Common fine print: starts dormant; each turn you hold a dormant world the Chaos die rolls, and on its number the world wakes for both players; playing it puts it in force, replacing any world already in force.
- **Trial by Combat** (C). Why: captures are no longer certain; the two pieces fight. Fine: kings never fight; no fight if losing it would expose your king; Pass & Play is a live fight, online a best of five picks. Demo: a capture opens the fight banner.
- **Crown Run** (C). Why: a new way to win: walk your king to the far back rank. Fine: checkmate still wins; the king must arrive legally. Demo: a king steps onto rank 8.
- **Claim the Throne** (C). Why: win by holding the centre with your king. Fine: your king must be on d4, e4, d5 or e5 at the start of your turn, not in check; checkmate still wins. Demo: king on e4 survives a turn.
- **Pandemonium** (C). Why: every move card played becomes a permanent law for both sides. Fine: effect cards, control cards, worlds and Jester cards never become laws; laws show beside the board. Demo: Masquerade is played and then every bishop on the board jumps.

## 5. Build plan (after approval; each stage starts with the usual workflow question)
1. **Help and categories (UI only, no server deploy).** `app/ui/card-help.js` (data, panel, `CM.miniBoard`), collection Kind row and Movement piece row, inspect wiring in `collection.js` and `hand.js`, `tests/audit/help.cjs`, collection and hand audit counts. Help text for the 35 existing cards. Sonnet medium writers for the help text per category (brief files), one Opus review of the fine print against `game.js`.
2. **Jester rank plumbing** (game.js `ranks`, decks quotas, card frame, chips), with the first Jester card that needs no status: **Changeling**. Engine tests, server tests, redeploy.
3. **Statuses** (stage 5 of the chaos engine): the layer, then Tin Soldier, Red Cloak, Ugly Duckling, Blunderbuss, Love Potion, Plague Rat; **Snare last** (hidden info).
4. **Here Be Dragons** in its own stage (new piece type and art).
5. Playtest 3 (records which card decided each game), then rank and quota tuning.

Plates for the nine new cards follow `docs/review/plate-brief.md`; the mockup uses placeholders.

## 6. Open points
- Jester quota (1 up to 10 cards, 2 from 15) is a guess until Playtest 3.
- Plague spread speed (every ply vs every round).
- Fireballs: settled at stage 4 (section 8): only the opponent fires, through pieces.
- Status badges on the table board are a new component (the mockup shows them on the mini board); the table version needs its own look check at stage 3.
- Not verified: how any new card plays in practice (no engine code exists); CPU cost of the new `legal()` simulations.

## 7. Stage 3 build notes (statuses, 2026-12-12)

**User decisions:** main session, no workflow; Plague spreads every ply; table badges use **variant B (base ring plus count chip)** from `docs/review/status-badges-mockup.html`, except the snare, which uses variant A's dashed square marker (user: stacked corner pills cover the top of the piece on small screens). The help mini board follows the same look.

**Engine model (decisions I made):**
- `s.status` is an array of `{kind, at, owner, plies?, n?, seat?}`; it is absent until the first status (ordinary chess never gets the field). Kinds are never card ids (the server's leak audit treats card ids as leaks, as with Changeling's `trade`): `shield` (Tin Soldier), `taunt` (Red Cloak), `cygnet` (Ugly Duckling), `gun` (Blunderbuss), `charm` and `follower` (Love Potion), `sick` (Plague Rat), `trap` (Snare). Love Potion's text is 92 characters (the table in section 2 said 91). `owner` is an army. Piece statuses travel with their piece (moves, castling rook, Understudy, Changeling trade) and vanish with it; `snare` stays on its square.
- `plies` counts positions left. Each `resolveMove` first ticks every existing status (minus 1, gone at 0), then adds the card's new statuses at full count. Tin Soldier 3 (covers the opponent's next two turns), Red Cloak 1, Blunderbuss and Love Potion 8 (gone after the owner's fifth move, the card's own turn being the first), Plague 6, Duckling and Snare none.
- Order inside `resolveMove`: move; card board effects (Ashen Foal, Drummer Boy, conversion or defection, duckling count); tick (plague deaths); snare spring on the moved piece (tested on that board, so it is exact); new statuses; plague spread from every piece infected before the spread step (no chaining in one ply). Plague on a piece that is no longer a pawn, knight or rook is cured.
- **Red Cloak:** forced only when a no-card move (laws included) can capture the cloaked piece; then every legal move, with any card, must capture it. `legal()` does not know the hand, so a capture only a card could make does not force. Cached per state by board signature.
- **Blunderbuss:** the shot is a king capture two squares away (middle empty); since 2026-12-12 (user, after stage 4) the king stays where it is and the target is removed, like the Dragon's burn (a ranged move `shot`, effect `{kind: 'shot', at, piece}`; it scores like a capture, opens no duel, and a status card never shoots); in attack mode the reach covers that square whatever stands on it, so it guards squares and can give check. The card's own move excludes castling.
- **Love Potion:** a charmed queen's move that ends beside enemy non-king, non-queen pieces needs a pick (`picks()`), mandatory; if the move makes her give check there is no pick and she and her followers defect. A Drummer Boy or Snare move by the charmed queen converts nothing (one pick per move). Followers keep the charm's remaining plies as a mark and stay converted after it ends.
- **Pick phase:** `picks(s,i,j,p,card,outcome)` returns Drummer Boy placements, Snare squares (empty squares of the mover's half after the move, not on an own snare) or conversion squares; it never reads enemy snares, so it leaks nothing. `place` carries the pick.
- **Snare effects:** placement `{kind:'trap', at}` and a snare that held `{kind:'spring', result:'held'}` reach only the owner's seat; `sprung` and `cleared` are public. `seat` on the status is the seat that placed it (hidden per seat online).
- **Ugly Duckling:** the grown piece is drawn in `applyEffects` (`grow`), as Changeling's trade is.
- **Blunderbuss and castling:** `advance()` treats a king's two-file move as castling only onto an empty square, so a sideways shot never moves a rook.
- **Deaths and rights:** after a status step, a corner without its rook loses the castling right, and en passant ends when the double-stepped pawn died.
- **Review fixes (Opus high review):** legality and picks read `seen(s)`, the state without the other seat's traps, so a server reject never reveals a snare (it did for Changeling, and for Snare picks under a Treaty); a snare springs only on the moving army's pieces (an own snare used to kill a queen that had just defected, which made an illegal defection legal); with statuses, Drummer Boy checks every square on the full move (a plague death could expose the king, or leave the square taken when the pawn lands); traps are keyed by the seat that hid them, so two seats' traps can share a square under a Treaty; a Snare after a defended duel still offers squares; plague deaths score nobody (session and server subtract them). Love Potion conversions do score the won piece, like a capture (my decision).

## 8. Stage 4 build notes (Here Be Dragons, 2026-12-12)

**User decisions:** main session, no workflow. Fireballs: only the Dragon's opponent fires, and a fireball flies **through pieces** (any rook on the Dragon's rank or file). A Dragon aimed at an enemy pawn **always burns it** (it never moves onto a pawn), so a move needs no new field. A Dragon may capture an unscorched enemy Dragon (it jumps like a knight). Scorch marks use the stage 3 badge style (variant B, ring plus count chip): ember at one mark, crimson at two. The Dragon's art follows the user's reference picture (`docs/review/dragon-mockup.html`; drawn by Codex from the brief `tasks/cards-v2/stage4-dragon-art.md`, accepted as is): an S-shaped body, a right-facing head, a fin and its own slab base, so `chessman('d')` leaves out the shared base.

**Engine model (decisions I made):**
- Card id `dragon` (Jester, Board, 92 characters), in `PLAIN` (its move is a plain knight move; removing your own pieces never makes an illegal move legal), never a law. Piece letter `d`/`D`. Effect kinds `fuse {at, lost: [knight, bishop]}`, `burn {at, piece}`, `scorch {at, n}`; status `{kind: 'scorch', at, owner: the firing army, n}`. None is a card id.
- **Playable** on one of exactly two knights of the army that also has a bishop (three knights after promotions: unplayable). The knight makes a normal knight move (a capture too) and becomes a Dragon on its square; the army's other knight and a bishop go. **Bishop pick:** with two or more bishops the mover picks one (`picks()`, session kind `fuse`), offered only if the whole move leaves the king safe; with one bishop it goes without a pick. `legal()` needs one safe bishop (`fuseBishops` simulates the whole move, statuses included). A repelled knight (Trial by Combat) fuses nothing and costs nothing else.
- **Ranged moves** (`ranged(s,i,j)`, read from the board): a Dragon on an enemy pawn burns it (`burn`), a rook on an enemy Dragon with fewer than two marks throws a fireball (`fire`). `advance()` leaves the mover in place. Neither opens a duel. A burn scores the pawn for the mover; a fireball scores nothing and `hits()` does not count it as a capture (Red Cloak). A fireball needs no card and can't be a card's move; status cards never burn (they move their piece).
- **Capture rule:** `targets()` drops captures of an enemy Dragon with fewer than two marks unless the mover is a knight or a Dragon (non-attack mode only, so `threat()` is unchanged). Knight cards and knight laws (Stage Fright, Moon Courier, Echoing Hooves, Moon Ferry, Ashen Foal) don't apply to a Dragon; Tin Soldier and Red Cloak may move one; the plague never infects one (a fused sick knight is cured).
- **The curse:** a pawn has Cold Feet while the other army has a Dragon on the board (computed in `targets()`, not stored), home-rank promotion included.
- **Values:** fighter health 15; material 6 (session and server `MATERIAL`; my call, between a rook and a queen; Playtest 3 may tune it).
- **Review (Opus high, no important findings; fuzz of about 4.6 million legal moves and 64,000 random-game plies, all clean):** fixed with a test first: the card's move is a plain knight jump only (under Pandemonium an Understudy swap with your own bishop used to remove the wrong bishop; knight laws no longer extend the fusing jump). Kept as they are (my calls): a fireball may hit a Tin Soldier-shielded Dragon (a fireball is not a capture); a charmed queen may win a fresh Dragon (Love Potion converts any non-king, non-queen neighbour, and scores it like a capture); an Ashen Foal law still leaves a pawn when the fusing knight captures.
