# M3 chaos engine: design (stage 0, 2026-12-11)

Status: the user made decisions D1-D8 and approved the stage plan on 2026-12-11. Rules in sections 3 and 4 are final. Sections 6 and 7 hold the agreed direction and draft numbers. Each of those stages starts by finishing its section and getting the user's OK before any code.

Sources: Playtest 1 future improvements and Playtest 2 fixes in `docs/status.md`. Design items 6, 7 and 9 come from `docs/review/playtest-2.md`. The untracked ideas file `docs/ideas/chaos.md` was written by another session. The parts used here are restated in this document, so this file stands on its own.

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
| pickpocket | Pickpocket | Epic | Make a normal move; your opponent discards a random card. | effect `discard` with server randomness. The discarded card goes to the opponent's used pile. |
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

## 6. Stage 4 fighter Trial by Combat (direction; numbers finalized at stage start)
- **Health:** piece value times a factor (draft: pawn 1, knight/bishop 3, rook 5, queen 9; times 2).
- **Each round** both seats secretly pick Strike, Guard or Special. The attacker picks first, sealed, as today.
  - Strike deals the striker's value in damage.
  - Guard takes half damage and beats Special.
  - Special deals double but is punished by Guard: the Special user takes the guard's value.
- **End:** a piece at 0 health loses. The loser is removed, so the attacker can die, and the same `defended` / `capture won` outcomes apply. A round cap (draft 5) ends it with the higher remaining fraction winning, and ties go to the defender.
- **Rules live in `game.js`** (`duelRound`, from stage 1). The server keeps picks hidden until both are in, as today. Protocol picks stay `0/1/2`.
- **Fight screen:** its own moment over the table, with the two chessmen, health bars, pick buttons, and the stage's main FX and SFX moments. A mockup is approved first.
- **D6 still holds:** no duel if losing would expose the king.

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
