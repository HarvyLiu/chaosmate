# Chaos world activation: numbered worlds and replacement

Status: design, 2026-12-11. Built on the table rules redesign (80b5c8a, server 839d0395).
Mockup: `docs/review/chaos-activation-mockup.html` (serve the repo over http, as for the other mockups).

## 1. The rule

World cards are the rank 5 (Chaos) cards. Each has its own fixed number, in catalogue order:

| No. | Card | id |
|---|---|---|
| 1 | Trial by Combat | `duel` |
| 2 | Crown Run | `race` |
| 3 | Claim the Throne | `hill` |
| 4 | Pandemonium | `chaos` |

- **The die** is a d6, or a die with one side per world once there are more than six worlds. With four worlds, 5 and 6 are blanks.
- **When you roll.** After your move, at your draw step, you roll once if your hand (after the draw) holds any dormant world card. That covers today's case (you just drew a world card) and every later turn while one is still dormant. A Second Post extra draw does not roll on its own: the turn's one roll comes right after and covers it. You roll even when your deck is empty (user, 2026-12-11).
- **What a roll wakes.** One die per roll. The dormant world card in the roller's hand whose number came up wakes (user: roller's hand only). Numbers are unique per card, so one roll wakes at most one card id.
- **Per id, for both players, for good.** A wake makes that id awake in both hands and for copies drawn later (user: later copies stay awake). Today's global `s.awake` (one 6 wakes every world in both hands) goes.
- **Rolling stops** when nothing in your hand is dormant, and starts again when you draw a world card whose id is still dormant.
- **Worlds replace each other.** Playing an awake world card while another world is in force ends the old world and its win condition; the new world is the objective from its own move on (that move already follows it: a capture made with Trial by Combat duels, as today). A world card whose own world is already in force cannot be played (user). Replacing Pandemonium ends its laws (`s.laws` emptied).
- **Tables.** The Chaos table keeps world cards out of its decks (T3 stays), so nothing rolls there. Full Table and Unhinged roll and replace; Unhinged still has no Pandemonium, so its die has blanks 4 to 6. Unhinged slot laws are never touched by a world change.

## 2. Engine (`game.js`)

State: `s.woken`, an array of awake world ids in catalogue order (`[]` at start), replaces `s.awake`. It is public. A new array is made on each wake (laws-style; arrays in `s` are never mutated).

New exports:
- `WORLDS`: the rank 5 ids in catalogue order. `worldNo(id)`: 1-based number, 0 for a non-world. `DIE_SIDES = Math.max(6, WORLDS.length)`.
- `dormant(s, hand)`: the distinct world ids in `hand` not in `s.woken`, catalogue order.
- `rollWorlds(s, hand, random)`: `null` when `dormant(s, hand)` is empty; otherwise rolls `1 + floor(random() * DIE_SIDES)`, sets `s.woken` when a held dormant card matches, and returns `{die, sides, woke}` (`woke` an id or null). Like `draw` today it updates the fresh state the caller just made with `resolveMove`.

Changed:
- `draw(deck, hand)`: draws only; returns the id or null. No die. (Signature loses `s` and `random`.)
- `applyEffects` draw result becomes `{kind:'draw', seat, id}`: no `text` (it held the old die text).
- `cardReady`: a world card needs `s.woken` to include it and `s.mode !== id`. The "no world in force" block goes.
- `resolveMove`: a world card sets `n.mode` as today; when it replaces Pandemonium on a table that is not Unhinged, `n.laws = []` (the laws strip shows `0 laws` only while Pandemonium rules, and it no longer does).
- `duelOpens`: a world card's own move is judged under that world (today only `duel` with no world in force). So Crown Run played while Trial by Combat rules makes a capture that does not duel; Trial by Combat played while Crown Run rules makes one that does.
- `ending()` CPU skip (`PLAIN`): world cards stay skipped, except while Pandemonium rules with laws in force, because replacing it clears the laws and can change which moves are legal (the move is checked for king safety without the laws). The equivalence test against the naive scan gets Pandemonium positions with a world card in hand.
- `start()`: `woken: []` instead of `awake: false`.

Not changed: card texts, `SLOT`, `lawFate`, `LAWFUL`, the Chaos table's opening world, `randomMove` (it only gets playable cards).

## 3. Session, server and events

Order in `commit()` (session.js and match.js, kept in step for parity): resolve, spend the card, `applyEffects`, clocks, `draw`, **`rollWorlds` on the mover's hand**, end check. The roll comes after the draw so a just-drawn world card rolls at once, as today.

- `lastMove.roll` and the `draw` event's `roll` become `{die, sides, woke}` or null; `rollText` and `awakened` go. The roll happens even with an empty deck, so a `draw` event is sent whenever there is a draw or a roll (`dealt` false, `id` null when only a roll).
- The `world` event gains `replaced`: the id of the world it ended, or null.
- Online the server rolls, with its own randomness, inside `commit` (timeouts and defended duels included, as they go through `commit`). Rolls are public: `view.js` and `redact` pass `roll` unchanged; only the drawn card id stays hidden from the other seat. A wake shows the other player which card the roller held; today a roll already shows that a world card was drawn.
- `debugBoard` sets `woken: []`.
- Old rooms: a room live during the deploy keeps its old `s` with `awake` and no `woken`; the engine reads a missing `woken` as `[]`, so its world cards turn dormant again. Clients on the old hash are already refused (`outdated`). No migration.

## 4. UI

**Card face** (`app/ui/card.js`, all variants that show the band): a world card's band gets a small die face with the card's number (pips, in the Chaos colour) before the `№`, with an accessible "World number 2". Compact cards show it in place of the hidden rank. Collection and inspect get it for free. The mockup shows it.

**Hand seal** (`app/ui/hand.js`): a dormant world card's seal reads `Dormant` plus the same die face with its number. Lock reasons:
- dormant: `Dormant. Wakes for both players when its number, N, is rolled. You roll after each move while you hold a dormant world card.`
- same world in force: `Crown Run is already in force.`

**Curtain** (Pass & Play, `moments.js`): the roll block stays (die tumble, then caption).
- Wake: `Chaos die: 2` / spark + `Crown Run wakes for both players`.
- Miss: `Chaos die: 5` / `No match. World cards stay dormant`.
The `is-six` styling becomes `is-woke`. A die with more than six sides (not reachable with four worlds) would show its number on a flat face; not built now.

**Online** (no curtain): a toast for every roll on the `draw` event, for both seats: `White rolled 2: Crown Run wakes for both players.` or `Black rolled 5: no world card wakes.`

**World banner**: kicker stays `The world changes`; when `replaced` is set a line `Replaces Claim the Throne` follows the rule. The objective card already re-renders on `world`, and the laws strip hides once Pandemonium is gone.

**How to play** (`moments.js` step "Chaos cards and the d6", renamed "World cards and the die"):
> World cards arrive dormant, each with its own number. After each of your moves, while you hold a dormant one, roll the die: the card whose number comes up wakes for both players. Playing a world sets how the game is won; a later world replaces it.

## 5. Tests

Engine (`tests/engine.cjs`, first):
- `WORLDS`, `worldNo`, `DIE_SIDES` (6 with four worlds).
- `rollWorlds`: null with no dormant card; a match wakes that id only; a miss changes nothing; a number held by nobody in the roller's hand wakes nothing; an awake id in hand does not cause a roll; `s.woken` is a new array.
- `cardReady`: dormant false; awake true; awake but same world in force false; awake while another world rules true.
- `resolveMove`: race replaces hill (`mode`), hill replaces Pandemonium (`laws` `[]`), Unhinged laws survive a world change; Pandemonium replacing another world starts empty laws.
- `duelOpens` with a world card under another world (both directions).
- `ending`: each world's win (Trial: mate; Crown Run: back rank; Throne: centre; Pandemonium: mate) and the replaced one no longer wins (a king on the centre after Crown Run replaced Claim the Throne; a king on the back rank after Throne replaced Crown Run). Ordinary chess mate and stalemate unchanged. The `PLAIN` skip equivalence test with a world card in hand under Pandemonium laws.
- `applyEffects` draw: no die.
- `start()` shape with `woken: []`.

Session (`tests/flow.html`): a dormant card rolls each turn until it wakes; stops after; an empty deck still rolls; `draw` event and `lastMove.roll` shape; world replacement emits `world` with `replaced`.

Server (`server/test`): match roll in commit and on a timeout; `redact` keeps `roll` for both seats and hides only the id; parity fuzz with world cards in decks so rolls, wakes and replacements are compared seat by seat; `debugBoard`.

Audits: hand (seal number, lock texts), moments (curtain wake and miss captions, banner `Replaces`), collection (world die badge), online e2e (toast). Counts in audits change where they count nodes.

## 6. Engine hash and deploy order

`game.js` changes, so the engine hash changes. Order: regenerate `server/src/gen/engine.js` (`node server/scripts/gen-engine.mjs`), full suite, commit, push (Vercel serves the new `game.js`), check Vercel's hash matches the local one, then `cd server && npx wrangler deploy` only with the user's yes, then the production hello check (new hash `welcome`, old hash `outdated`).

## 7. Open points (decided)

| # | Point | Options | Decision |
|---|---|---|---|
| A1 | Which cards a roll can wake | roller's hand / any id | Roller's hand (user) |
| A2 | Later copies of a woken id | stay awake / arrive dormant | Stay awake (user) |
| A3 | Same world again while in force | blocked / allowed (Pandemonium resets laws) | Blocked (user) |
| A4 | Empty deck | still roll / only on a draw | Still roll (user) |
| A5 | Roll timing | at the draw step after the move / at the start of the owner's turn | Draw step: one place in `commit`, shown on the curtain with the draw, and the Second Post draw needs no second roll (mine) |
| A6 | Numbers | catalogue order 1-4 / by strength | Catalogue order, as proposed; a new world takes the next number (mine) |
| A7 | Number on the card | die face in the band / numeral in the name line | Die face in the band, the game's die look (mine; see mockup) |

## 8. Build notes (2026-12-11)

Built in the main session (user's choice), engine tests first. Design and mockup approved as written.
- **Engine:** `WORLDS`, `worldNo`, `DIE_SIDES`, `dormant`, `rollWorlds`; `draw(deck, hand)` returns the id or null. The CPU skip keeps worlds out of the no-card scan except under Pandemonium with laws; a stalemate that only a world card breaks (by clearing an Echoing Hooves law) is a test.
- **Events:** `draw` {seat, id, roll}; a roll on an empty deck sends `draw` with `id: null`. `world` {id, replaced}. `lastMove.replaced`.
- **Privacy:** a woken card's name is public (the curtain and the toast say it), so the handoff privacy checks in `tests/flow.html` and `tests/audit/moments.cjs` treat `lastMove.roll.woke` like the played card. The server leak audit lists `s.woken`, `roll.woke` and `replaced` as public paths.
- **UI:** `CM.worldDie(n)` (card.js) draws the die face used on the card band and the hand seal; a woken world card waiting on its own world shows the Waiting seal.
