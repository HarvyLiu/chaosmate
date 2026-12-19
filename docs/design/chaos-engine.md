# M3 chaos engine: design (stage 0, 2026-12-11)

Status: the user made decisions D1-D8 and approved the stage plan on 2026-12-11. Rules in sections 3 and 4 are final. Section 6 is final (stage 4). Section 7 holds the agreed direction. Each of those stages starts by finishing its section and getting the user's OK before any code.

Sources: Playtest 1 future improvements and Playtest 2 fixes in `docs/status.md`. Design items 6, 7 and 9 come from `docs/review/playtest-2.md`. The untracked ideas file `docs/ideas/chaos.md` was written by another session. The parts used here are restated in this document, so this file stands on its own.

**2026-12-19 playtest follow-up:** Treaty of Two Crowns is temporarily unavailable for new decks and rematches. It remains inspectable in Collection, and cards already in active matches still play normally. Saved drafts drop only the Treaty copies. Import flags Treaty in old codes. Tin Soldier remains available during balance design.

## 0. Decisions (user, 2026-12-11)

| # | Question | Decision |
|---|---|---|
| D1 | Scope | All four big pieces: move-plus-effect cards, Pandemonium, a fighter-style Trial by Combat and a piece status system. Plus the three Playtest 2 rule fixes and the rarity change. |
| D2 | Mana | **No mana in this milestone.** Every card is an alternate move, so two cards in one turn would be two moves. Rank already acts as the cost. Revisit after Solo. |
| D3 | Cold Feet / Broken Compass | Keep the home-rank promotion as a feature. **Cold Feet Normal to Rare; Broken Compass Epic to Mythic.** |
| D4 | Wider rarity table | **Not now.** Playtest 3 records which card decided each game, then a rebalance follows from that data. |
| D5 | Banners plus Treaty (item 6) | **Treaty ends any active loan, and Borrowed Banners can't be played while a loan runs.** |
| D6 | Duel and check (item 7) | **No duel if losing it would leave your king in check;** the capture just happens. |
| D7 | Claim the Throne (item 9) | **Hold it one turn:** you win if your king still stands on a centre square, not in check, when your next turn begins. |
| D8 | VFX / SFX | **CSS + WAAPI visuals and synthesized WebAudio sound,** with no asset files. A sound toggle goes in settings, and reduced motion gives fades only. |
| D9 | Order | Already agreed: the chaos engine first, then Solo, then the tutorial. Solo's computer player must know every rule, so the rules settle first. |

### Decisions I made (recorded in `docs/status.md`)
- **Pandemonium is a fourth Chaos world** (rank 5), not a new rank. The one-world-per-game rule and the deck quotas stay unchanged. "Objective" (how-to-win) and "Chaos" (rule-breaking) become a **label** on rank-5 cards, shown on the card, not a seventh rank. A new rank would change every `LIMITS` row, `cap`, the presets and every saved draft.
- **Merging pieces is parked.** It needs new piece types, new chessman art and many move-set combinations. It stays in the ideas file.
- **Fighter before statuses.** The fighter replaces a self-contained system (the duel). Statuses change check detection, the riskiest engine change, so they come last, when everything else is stable.
- **Duel rules move into `game.js`.** Today `session.js` and `server/src/match.js` each keep their own copy (`STAMINA`, the round logic). The fighter will have one shared pure function.
- **Saved drafts are trimmed, not dropped.** A draft that breaks a new quota loses its last over-quota cards and stays as an unfinished draft. Today `valid()` fails it and silently swaps in the starter deck.
- **Engine version check online.** The client and the server both report a hash of the generated engine. A mismatch shows "A new version is out. Reload to play." instead of desyncing. Vercel deploys on push and the server deploys by hand, so a window of mismatch always exists.

## 1. Constraints that shape everything
- **`game.js` is the single source of rules.** The server embeds it through `server/scripts/gen-engine.mjs`, along with `app/core/decks.js`. Any rules change means: engine tests first (`tests/engine.cjs`), then `cd server && npm test` and `npm run test:int`, then a server deploy with the user's yes. Push the static site first, then `npx wrangler deploy`.
- **Invariant:** every effect keeps check, checkmate and stalemate correct, because that is how the game ends. `legal()` and `ending()` must see every new move source.
- **Workers Free CPU limit, 10 ms.** `ending()` is chunked (CHUNK = 3 cards per invocation). Pandemonium laws and statuses make each `legal()` call dearer. Each stage that grows move generation re-measures the worst case with `npm run test:int` and the CPU case. It re-checks production with `wrangler tail` after deploy. If the 10 ms is at risk, lower CHUNK first.
- **Hidden information:** hands, decks and the new discard pile and mines must stay out of what the server sends the other seat (`server/src/view.js`). In Pass & Play the handoff curtain hides them.
- **One look:** effects use the existing tokens (`app/styles/tokens.css`, rarity colours, `--dur-*` / `--ease-*`) and `CM.motion`. New component kinds (the fight screen, the placement picker) are shown to the user as mockups before they are built.

## 2. Stages

Each stage runs in a fresh session, handing over through `docs/status.md` and this document. Workflows run only when the user asks. Each stage ends with its result shown to the user before the next one starts.

| Stage | What | Engine? | Server deploy? |
|---|---|---|---|
| **0** | This plan and design doc. | no | no |
| **1 Foundations** | The rule fixes (D5-D7), the rarity change (D3) and draft trimming. The engine refactor: a list of active move sources in `targets()`, an effects channel out of `resolveMove`, a used-card pile per seat, and the duel rules moved into `game.js` with today's behaviour unchanged. The engine version check. | yes | yes |
| **2 Cards A** | Move-plus-effect cards, three pure move cards and Pandemonium (section 4). Plates for 8 new cards. Hand and curtain copy. | yes | yes |
| **3 FX** | `CM.fx` visuals and sound (section 5) over every existing event and the stage 2 cards. A mockup is approved first. | no | no |
| **4 Fighter** | Trial by Combat as a fighter: rules in `game.js`, the fight screen, protocol picks (section 6). | yes | yes |
| **5 Statuses** | The status layer, then Shield, Taunt, Kill Streak and the King's Shotgun; Mines last, with hidden info (section 7). | yes | yes |
| **6 Playtest 3** | Automated two-seat run plus a play by the two friends. Record which card decided each game (D4 input). Fix, deploy, push. | - | yes |

Stages 1-3 and 4-6 can count as two milestones (M3a, M3b) for the token review and hand-over, with Solo after M3b.

## 3. Stage 1 rules (final)

### 3.1 Rarity (D3)
- `retreat` (Cold Feet): rank 0 becomes rank 1 (Rare). `compass` (Broken Compass): rank 2 becomes rank 3 (Mythic). Both keep 2 copies (`cap` is 1 only from rank 4).
- **Effects:** Compass leaves the Quiet Table preset, which keeps ranks below 3. Cold Feet stays in it. The pool counts still fill every quota:
  - Normal 5 faces, so 10 copies, covers the Rapid Quiet quota of 8.
  - Rare 6 faces, so 12, covers 6.
  - Epic 4 faces, so 8, covers 4.
- **Starter decks:** `starter()` is deterministic from the pool order, so starter lists change. Test fixtures that assume a starter list are regenerated, never hand-guessed.
- **Lists to update** (the rank counts per format must pass `CM.decks.valid`):
  - `tests/audit/online.cjs` decks, lines 56 and 61.
  - `server/test/*` deck and hand fixtures (`match.test.mjs` uses `compass` in hands; hands are not quota-checked, but re-check every deck fixture).
  - `tests/flow.html` and `tests/online-flow.html` fixtures, and any audit that seeds `cmDecks`.
- **Draft trimming:** `get()` keeps the longest valid prefix of a saved draft instead of falling back to the starter, and stores it back.

### 3.2 Borrowed Banners and Treaty (D5)
- Today `resolveMove` sets `loanMask = (loanMask >>> 1) ^ (borrow ? 3 : 0)` and flips `swapped` for `swap`. Overlapping loans compose, which gave game A four plies in a row.
- New:
  - Playing `swap` sets `loanMask = 0`. The treaty replaces the loan.
  - `borrow` has no legal moves while `loanMask !== 0`, so it shows as unplayable in the hand, with the reason "A loan is already running."
- **Invariant (engine test, random games plus forced sequences):** no seat moves more than 2 plies in a row. Borrowed Banners alone still gives W W B B. That is the card's identity, and the card text stays.
- **Amendment (user, 2026-12-11, stage 1):** the invariant test showed that D5 alone is not enough. A seat that just made the second borrowed ply of a loan could, on its next own ply, play Banners (or Treaty) and move 3 plies in a row. So **Banners and Treaty also can't be played by a seat that made the previous ply too.** Engine `locked(s, card)` returns `'loan'` or `'twice'`. The hand shows the card as "Waiting", with "A loan is already running." or "You also made the last move, so this card must wait a turn." Treaty during a loan still works on the other seat's borrowed ply.

### 3.3 Trial by Combat and check (D6)
- New pure function `duelOpens(s, i, j, card)` in `game.js`: `contested(...)` and the defended outcome leaves the mover's king safe. `legal()` drops the `|| safe('defended')` gate. A capture is legal when the won outcome is safe. A duel opens only when `duelOpens` is true; otherwise the capture resolves at once as a win.
- `session.js attempt()` and `server/src/match.js` call `duelOpens` instead of `contested`.
- **Card text:** "How to win: checkmate. Captures between non-kings open a secret-choice duel, unless losing it would expose your king." Shipped shorter in stage 1 (117 characters overflowed the hand's compact spread; the longest text that fits is about 92): "How to win: checkmate. Non-king captures open a secret duel unless losing would expose your king."
- **Tests:**
  - A non-king can now capture the checking piece with no duel.
  - A pinned piece can capture along the pin with no duel.
  - A normal capture still opens a duel.
  - `ending()` sees these escapes, so fewer false mates.

### 3.4 Claim the Throne (D7)
- `ending(s)` no longer wins for the side that just moved onto a centre square. New rule: at the start of the side-to-move's turn (`s.turn`), if that army's king stands on d4, e4, d5 or e5 and is not in check, that army wins ("White wins · Claim the Throne").
- Order inside `ending()`:
  1. The throne check for `s.turn`.
  2. Crown Run for the previous mover, unchanged.
  3. Mate or stalemate.
- If the defender's ply checks the king, mates it, or the king had to leave, there is no win.
- **Card text:** "How to win: start your turn with your king on one of the four center squares, not in check, or checkmate." Shipped shorter in stage 1 for the same reason: "How to win: start your turn with your king on a center square, not in check, or checkmate."
- **Online:** a throne win is decided in the same `ending()` call as today (after the defender's move), so the chunked end check is unchanged.
- **Tests:**
  - The ply-11 line from Playtest 2 game B no longer wins on landing.
  - Holding one ply wins.
  - Being checked on the square doesn't win.
  - A win under Treaty names the army, as today.

### 3.5 Engine refactor (no behaviour change, proven by the existing tests)
- **Move sources:** `targets(s, i, card, attack)` builds `src = new Set([card, ...(s.laws || [])])` and each `card === 'x'` test becomes `src.has('x')`. `threat()` passes the laws too, so a law that adds a capture can give check. Stage 1 ships with `laws` always empty.
- **Effects channel:** `resolveMove` adds `lastMove.effects`, a list of `{kind, ...}` (stage 2 kinds: `draw`, `return`, `discard`, `place`). `session.js commit()` and `match.js` apply them to hands, decks and the used pile in one shared helper, `applyEffects(m, seat, effects, random)` in `game.js`. Board effects that need no choice are applied inside `resolveMove`.
- **Used pile:** `used: {White: [], Black: []}` gets every spent card, in session and match state. It is public: both players saw each card played.
- **Duel rules:** `STAMINA` and the round resolution move into `game.js` as `duelRound(fight, a, b)`. Session and match call it. Today's behaviour stays: Guard beats Strike, Feint beats Guard, Strike beats Feint, and the defender holds a double knockout.
- **Engine version:** `gen-engine.mjs` writes `ENGINE_HASH`, a short hash of `game.js` plus `decks.js`. The client computes the same hash at load and sends it in `hello`. On a mismatch the server answers `error outdated`. The client shows "A new version is out. Reload to play." The protocol subprotocol stays `cm1` and the field is additive.

## 4. Stage 2 cards (final rules; art and copy in the stage)

All follow the engine rule: one card is one move. Effects ride on that move.

| Id | Name | Rank | Text | Engine |
|---|---|---|---|---|
| post | Second Post | Normal | Make a normal move, then draw a card. | effect `draw` (no Chaos die unless the card drawn is Chaos, as today) |
| found | Lost and Found | Rare | Make a normal move, then shuffle one of your used cards back into your deck. | effect `return`: random card from the mover's used pile (not itself), inserted at a random deck position. Unplayable with an empty used pile. |
| drummer | Drummer Boy | Epic | Make a normal move, then place a pawn on an empty square of your second rank. | effect `place`: new phase `place` (like promote) where the mover picks the square. The placed pawn may give check. If no square is empty the card is unplayable. Online: the placement rides in the move message. |
| pickpocket | Pickpocket | Epic | Make a normal move; your opponent discards a random card. | effect `discard` with server randomness. Both players see the discard, which is ineligible for Lost and Found. |
| understudy | Understudy | Rare | Swap two of your adjacent non-king pieces. | move i to j onto a friendly piece; `advance` swaps. Must not leave own king in check. |
| bridge | Rope Bridge | Rare | A rook may pass through one friendly piece. | slide generator that skips one friendly piece |
| holiday | Royal Holiday | Mythic | Your king may jump as a knight, not into check. | knight targets for `k`. Not castling. |
| chaos | Pandemonium | Chaos (label Chaos) | How to win: checkmate. From now on, every card either player plays becomes a law for the whole board. | sets `mode = 'chaos'` and `laws = []`. Each later move card played (both seats) is appended to `s.laws` if it is a law-able card. |

Pandemonium rules:
- **Law-able:** every pure move-generator card (the rank 0-4 move cards plus understudy, bridge and holiday).
- **Not law-able:**
  - Effect-only cards and parts: Pocket Watch's bonus, the draw, return, discard and place effects, Ashen Foal's respawn. The move part of such a card is a normal move, so it adds nothing.
  - Control cards: Banners and Treaty.
  - Worlds.
- **Laws apply to both sides,** in `legal()`, `threat()` and `ending()`.
- **Shown:** a law strip beside the board lists the active laws, like the objective card in the right column. The exact layout is shown to the user in the stage.
- **CPU:** the laws make every `legal()` dearer. Measure the worst case (all laws active, 18-card hand) against 10 ms before the stage ships.

## 5. Stage 3 FX (built 2026-12-11; plan and decisions in `docs/review/fx-plan.md`)
- **`CM.fx`** (new `app/core/fx.js`) subscribes to bus events: `move`, `draw`, `world`, `duel`, `over`, plus `effect` for the stage 2 kinds. It plays a visual and a sound. It never changes game state. It never delays `settle()` beyond the budgets in `docs/status.md` (260/480 ms, 150 ms reduced).
- **Scale by rarity:**
  - Normal: a short ring on the target square.
  - Rare and Epic: a ring plus a trail along the move path.
  - Mythic and Legendary: a board-wide pulse in the rarity colour.
  - Chaos worlds and Pandemonium laws: a full-table effect, and the law strip lights up.
- **Visuals:** colours from `--rarity-*` tokens, timing from new `--fx-*` tokens in `tokens.css`. Transform and opacity only (WAAPI), on one overlay layer above the board.
- **Sound:** WebAudio, synthesized (oscillators, noise, envelopes), so there are no files and no licences.
  - A sound set: move, capture, card cast by rank, die roll, world, duel hit, mate.
  - The AudioContext starts on the first user gesture.
  - `settings.sound` (on/off) and a volume, in the existing settings dialog.
- **Reduced motion:** fades only, and no screen-wide pulses. Sound follows its own setting.
- **Checks:** Long Animation Frame worst under 50 ms in the table audit during the largest effect. FX are off in audits unless the audit tests them.

## 6. Stage 4 fighter Trial by Combat (final rules, 2026-12-12; playable mockup `docs/review/fighter-live-mockup.html`)

### 6.1 Decisions
| # | Question | Decision |
|---|---|---|
| F1 | Numbers | **Flat hits** (user). Health by piece, and every piece hits the same. The draft (health = value x 2, hits = value) made almost every mismatched fight a sure result: pawn into knight 0%, knight into pawn 100%. |
| F2 | Shape | **Pass & Play is a real-time fighter; online keeps secret picks** (user, 2026-12-12). Both use the same stage, HUD, health and three verbs. Real-time online would need lockstep input relay with 50-150 ms of delay and many messages per duel on Workers Free. |

Decisions I made:
- The three picks keep the protocol numbers 0/1/2 (Feint is renamed Special, same index).
- The round cap is 5. The event carries each round's damage, so the screen never re-derives rules.
- The real-time fight uses the same matchups as the picks, so the rules are learned once. Its sim reproduces the pick table exactly when both sides commit at close range; the mockup's Node check covers all 9 pairings.
- The real-time sim lives in its own client file, not in `game.js`: the server never runs it, and the engine hash stays about the rules it shares.

### 6.2 Health (both modes)
`HEALTH = {p: 7, n: 9, b: 9, r: 12, q: 15}`. Kings never fight (unchanged). An en passant defender is a pawn. `fight.h` holds `[attacker, defender]` health and `fight.max` their starting health.

### 6.3 Online: a round of picks
Both seats pick in secret: **Strike** (0), **Guard** (1) or **Special** (2). The attacker picks first, and the pick stays sealed until both are in, as today. Damage is listed as (to attacker, to defender):

| Attacker \ Defender | Strike | Guard | Special |
|---|---|---|---|
| **Strike** | 2, 2 | 0, 1 | 4, 2 |
| **Guard** | 1, 0 | 0, 0 | 0, 2 |
| **Special** | 2, 4 | 2, 0 | 4, 4 |

- Strike beats Guard: the guard takes 1 chip.
- Guard beats Special: the Special user takes 2 and the guard takes nothing.
- Special beats Strike: 4 against 2.
- Mirror picks trade: 2 each for Strike, 4 each for Special, nothing for Guard.

After each round, in order:
1. If the attacker is at 0 or below: **defended**. A double knockout counts as defended, as today.
2. If the defender is at 0 or below: **capture won**.
3. After round 5 (`DUEL_ROUNDS = 5`): "Time". The attacker wins only with a strictly higher share of health left (`h0 * max1 > h1 * max0`, integers); an equal share is **defended**.

Best-play odds for the attacker (a solver over every state, 5-round cap; rows attack, columns defend):

| | pawn | knight/bishop | rook | queen |
|---|---|---|---|---|
| pawn | 0.33 | 0.16 | 0.06 | 0.00 |
| knight/bishop | 0.62 | 0.37 | 0.22 | 0.07 |
| rook | 0.86 | 0.68 | 0.40 | 0.28 |
| queen | 0.97 | 0.87 | 0.66 | 0.41 |

Today's stamina duel gives 0.40 / 0.42 / 0.43 / 0.44 on the diagonal and 0.03 for pawn into queen, so the feel stays and the defender's edge grows slightly.

### 6.4 Pass & Play: the real-time fight
- **Sim:** a pure, integer, fixed-step sim at 60 ticks a second: `fightInit(maxA, maxB)` and `fightStep(state, [inputA, inputB])`. Inputs are bitmasks: left, right, jump, guard, strike, special. It is deterministic: the same inputs give the same fight.
- **Stage:** 1000 units wide. Fighters start at 330 and 670 and can never overlap. A jump lasts about 0.6 s. Guard only works on the ground, and a guarding fighter can't move. Strike also works in the air.
- **Moves (ticks of wind-up / active / recovery):**

| Move | Ticks | Reach | Hit | Into Guard |
|---|---|---|---|---|
| Strike | 6 / 4 / 12 | 110 | 2, stun 16, knockback | 1 chip |
| Special | 22 / 10 / 26, lunges forward | 120 | 4, stun 24, big knockback | parried: the Special user takes 2 and is stunned 44 |

  A Special shrugs off Strikes during its wind-up and active ticks (armour: the damage lands, the Special goes on). Two hits on the same tick both land. Each hit freezes play for 5 ticks.
- **End:** a 30 s timer. At 0 health: K.O. A double K.O. is defended. When time runs out, the same share rule as the picks applies, and a tie goes to the defender.
- **Facing (user, 2026-12-12):** each piece always faces its opponent, turning as soon as it is on the ground and free (walking back is a backstep). The chessman art faces left, so the screen flips it to match the sim's `dir`.
- **Hints (user, 2026-12-12):** the key legends (or touch pads) stay on screen for the whole fight, and the picks keep their "beats ..." lines and the one-line damage hint.
- **Controls:** keys for the attacker (left of the stage): A/D move, W jump, S guard, F strike, G special. For the defender (right): arrows move, jump and guard, K strike, L special. On coarse pointers, each player gets a pad in their own corner: a d-pad plus round Strike and Special buttons, multi-touch.
- **Flow:** "Ready / Fight!" (about 1.4 s), then the fight. Escape or the match menu pauses it, and the sim also stops while the page is hidden. At the end comes the K.O. or Time call, the result line, and Continue. Then the move commits with the outcome, exactly as a duel does today.
- **Session:** `CM.session` gets `duelEnd(outcome)` for local fights. It is accepted only in the `duel` phase of a local match, and the outcome must be `'capture won'` or `'defended'`. The final health also goes into the `duel` 'done' event. `duelChoose` stays for online and for the test pages.
- **No handoff during the fight:** both players share the screen and nothing is secret. The opaque layer still covers the table and hands, and the curtain follows as today.
- **Reduced motion:** gameplay movement stays (it is the game). There is no screen shake, no hit sparks and no pose tilts; damage numbers and calls only fade.

### 6.5 Engine (`game.js`, shared by session.js and server/src/match.js)
- `HEALTH` and `DUEL_ROUNDS` replace `STAMINA`.
- `duelStart(s, i, j)` returns `{h, max}` for the attacker on `i` and the defender on `j`.
- `duelRound(fight, a, b)` stays pure and returns `{h, hit: [toAttacker, toDefender], outcome, end}`.
  - `outcome` is `null`, `'capture won'` or `'defended'`; `end` is `null`, `'ko'` or `'time'`.
  - It reads `fight.h`, `fight.max` and `fight.round`. A stored fight with no `max` (a room mid-duel during the deploy) reads `max` as `h`.
- The `duel` event detail and the seat view add `max`, `hit` and `end`. These are public: both picks are shown once both are in. Nothing else in the protocol changes. A Standard flag-fall still picks at random.
- D6 still holds: `duelOpens` is unchanged, so no duel opens if losing it would expose the king.

### 6.6 The screen (moments.js; both modes)
- **Layout (both modes):** a full-screen felt layer, as today. It has three parts:
  - A fighting-game HUD: two slanted health bars with names and numbers, mirrored toward a gold badge. The badge shows seconds left in the live fight and "n of 5" for picks.
  - A side-view stage with the two chessmen on a checkered floor.
  - A bottom strip: the key legends or touch pads (live), or the pick buttons with the waiting and pass views (picks).
- **Health bars:** lost health first shows as a pale chunk that drains after a beat. Under reduced motion the bar just steps.
- **Poses:** guard (leans back behind a shield), wind-up and Special (chaos-red glow and lunge), Strike (a cream arc), stun, air, K.O. (falls over).
- **Hits:** spark, floating damage number ("-4" in chaos red for a Special), "Parry!", and stage shake on Specials, parries and the K.O.
- **Picks mode (online; user, 2026-12-12: the new mockup for both modes):** the same stage and HUD act each round out with the sim from close range, then show the table's numbers (the badge reads "n of 5"). Picks never reach the DOM before both are in. The online waiting views and the local "Pass to ..." view stay as today; online never uses the pass view, and local picks exist only for the test pages.
- **Sound** (`CM.sound`, synthesized):
  - `clash` for a Strike hit and for "Fight!"
  - `clank` for a block or a parry
  - a new `special` (a whoosh into a low thump)
  - a new `ko` (a low boom and two falling bell strikes)
- **FX:** the existing duel jolt on the final result.
- **How to play:** the duel step is rewritten (Pass & Play controls, and picks online).

### 6.7 Tests (engine first)
- **Engine:** every cell of the damage table, health per piece (an en passant defender is a pawn), knockout order (a double KO is defended), the cap with a higher, lower and equal share, and a stored fight with `max` missing.
- **Fighter sim (Node):**
  - All 9 pick pairings from close range give the table.
  - Strike into Guard chips 1, and a Special into Guard is parried.
  - Armour holds.
  - Bodies never overlap, and fighters stay on the stage.
  - A double K.O. is defended, and time-out follows the share rule.
  - The same inputs give the same result.
- **`duelOpens` and D6:** unchanged (existing tests).
- **Session and server:** they reach the same result for the same picks (parity). Picks stay hidden until both are in (view tests). A Standard flag-fall pick still resolves. `duelEnd` is refused outside a local duel or with a bad outcome.
- **Screen audits:**
  - Moments: the live fight driven by scripted inputs to a K.O. and to Time, the picks view, reduced motion, and the table hidden under the layer.
  - FX: worst main-thread frame under 50 ms during a live Special K.O.

## 7. Stage 5 statuses (direction; each card's rules finalized at stage start)
- **Data:** `s.status = [{kind, at, owner, plies}]`. `at` is a square. `advance` moves a piece's statuses with it and clears them on capture. `plies` counts down in `resolveMove`.
- **Candidates:**

| Status | Card idea | Rule sketch | Check-safety point |
|---|---|---|---|
| shield | Shield | Can't be captured for N plies | Never on kings (or mate breaks) |
| taunt | Taunt | Enemy must capture this piece if able | Getting out of check always comes first |
| streak | Kill Streak | Two captures on consecutive own turns: the piece goes up a tier (pawn, minor, rook, queen) | Promotion can give check, as normal |
| shotgun | King's Shotgun | For 5 plies the king may capture in a straight line up to 2 squares | `threat()` must include it |
| mine | Mines | A hidden square marker; a non-king entering is destroyed; a king clears it | The marker is hidden from the opponent. `view.js` strips it, and the curtain hides it. `legal()` must not leak it. A mine doesn't fire if that would leave the mover's own king in check. Open question for the stage: does that leak information? |

- **Merging** stays parked (decision above).

## 8. Test plan per stage
- **Engine first:** each rule above gets tests in `tests/engine.cjs` before the code. Each stage also runs:
  - the seat-alternation invariant (3.2);
  - parity of client and server (`server/test/parity.test.mjs`);
  - "test ordinary chess and each changed victory condition" (AGENTS.md).
- **Full suite before each commit:**
  - `node --test tests/engine.cjs`
  - `node tests/audit/smoke.cjs` and `--reduced`
  - the five screen audits
  - `cd server && npm test` and `npm run test:int`
  - `node tests/audit/online.cjs`, run alone

  Counts are kept in `docs/status.md` under Checks.
- **CPU:** the worst-case mate measured locally (int CPU case), then `wrangler tail` after each server deploy.

## 9. Risks
- **R1 CPU:** laws and statuses grow `legal()`. Mitigation: lower CHUNK, and keep a precomputed attack map per state if needed. Measure each stage.
- **R2 version skew:** client and server out of step during a deploy. Mitigation: the engine hash (3.5).
- **R3 scope:** four big pieces in one milestone. Mitigation: stages ship independently. Each ends with a deployable, tested game, and the user can stop after any stage.
- **R4 hidden info leaks:** discard, used pile and mines. Mitigation: `view.js` tests per seat for every new field.
