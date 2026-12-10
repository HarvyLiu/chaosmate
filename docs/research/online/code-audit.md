# M2 online: code audit (hidden information, randomness, phases, clocks, seams)

Scope: `game.js` (frozen engine), `app/core/session.js` (match controller), `app/core/decks.js`,
`app/core/shell.js` (clock loop), with the parts of `app/screens/table.js`, `app/screens/moments.js`
and `app/ui/hand.js` that handle handoff, duel and the Chaos die. Line numbers are at commit 8623fbd.
Facts below were read from the code; nothing was run.

Key takeaway: whoever decides game end must see BOTH hands (`ending()` looks at the next mover's
hand), and one RNG stream produces both deck orders and every die roll. So one party must be
authoritative over hands, decks and the RNG; a client that receives `CM.match` today would hold all
of it, because `CM.match` is a plain global readable from devtools.

## 1. Hidden information

"Hidden" online must mean "never sent to that client": anything in `CM.match` is readable in devtools.

| Item | Where it lives | Who may see it | Notes |
|---|---|---|---|
| Hand contents (card ids) | `M.hands.White/Black` (session.js:19); grown by `draw()` game.js:94 (`hand.push`), spent in `commit` session.js:207 | Owner only | Count is public (table.js:315-318 shows opponent hand count and fan of backs). |
| Deck order and contents | `M.decks[seat]` (session.js:19), set by `shuffled(CM.decks.get(seat))` session.js:85; top of deck is the LAST element (`deck.pop()` game.js:94) | Nobody (not even owner) | Count is public-ish: table.js:323-327 shows own deck count; opponent's is derivable (deck size minus draws). |
| Deck list (composition) | `CM.decks.get(seat)` from `localStorage.cmDecks`, key `preset|format|worlds|seat` (decks.js:3, 16, 65-69) | Owner (design choice) | In Pass & Play both decks live on one device and both are editable. Online each device only has its own; the joiner's list must be sent to the authority and validated (decks.js:41-49 `valid()` reads the global `CM.settings`, so the authority must validate under the MATCH settings, not its own). |
| Newly drawn card id | bus `draw` detail `{seat, id, roll, text, awakened}` session.js:231; `M.fresh[seat]` session.js:211; bus `reveal` `{seat, newest}` session.js:253 | Owner only | `draw.id` and `reveal.newest` are card faces; the opponent's client must get `id:null`. The curtain shows the drawn card face-down only (moments.js:140-152). |
| Armed card / selected piece before a move | `M.held`, `M.selected` (session.js:21); bus `arm` `{index, id}` session.js:122, `select` `{sq}` session.js:109 | Mover only | Pure local UI state. `arm` carries a hand card id, so `arm`/`select` must never be broadcast. Only the committed move is public. |
| Promotion choice in progress | `M.promotion`, phase `promote` (session.js:101-104, 130-142) | Mover only | Local until committed; the committed `promo` piece is public. |
| Secret duel choice | `M.fight.choices` (session.js:156, 173); first pick stored while `chooser` flips to defender (session.js:174-177) | Nobody until both chose | `duelDetail` (session.js:163-167) never includes `choices`; only `last:[a,b]` after both picks. moments.js:19 states the first pick is never written to the DOM; hand.js:507 turns the hand face-down while the other seat picks. Every round the attacker picks first (session.js:192). |
| Chaos die roll | `draw()` game.js:94; `M.lastMove.roll/rollText/awakened` session.js:221-224 | PUBLIC by current design | The curtain shown to the NEXT player (the opponent) displays the die (moments.js:156-167). A roll happens only when the drawn card is rank 5 (Chaos) and `s.awake` is false, so a visible roll already tells the opponent "a Chaos card was drawn". Online should keep this exactly (roll public, card id hidden) unless the design says otherwise. |
| Handoff curtain contents | moments.js:126-180 builds from `handoff.move` = `{...M.lastMove}` (session.js:242) | Public fields only | `M.lastMove` (session.js:222-224) holds from/to/piece/captured/gain/card(played, public)/outcome/promo/army/seat/scorer/world/dealt/roll/rollText/awakened/bonusMs: all public. No drawn id in it. Privacy acceptance #6 (ui-v3.md:83) and flow.html privacy check guard this. |
| Played card | `M.lastMove.card`, bus `move.card` | Public | status.md: "Played card is public". Once played it is also known to have been in that hand. |
| Objective / world card | `M.s.mode` set in `resolveMove` game.js:81; shown by table.js:329-336 | Public | Not hidden. |
| `s.awake` | game.js:94 mutates the state object passed to `draw()` | Public | Gates `playable()` session.js:30 for both seats. |
| Scores, clocks, phase, result, turn, controller swaps (`loanMask`, `swapped`) | `M.scores`, `M.clocks`, `M.s` | Public | |

Rule computations that NEED hidden data:
- `ending(s, hand)` game.js:92-93 is called in `commit` with the NEXT mover's hand (`M.hands[activeSeat()].filter(playable)`, session.js:214): a card in the opponent's hand can turn checkmate or stalemate into "not over". The mover's client cannot decide the result on its own; the authority must hold the opponent's hand.
- `legal(s, i, card)` game.js:87-91 and `movable`/`targets` (session.js:35-44) need only the public board plus the mover's OWN armed card, so a client can highlight moves locally.
- `commit` (session.js:207-210) spends from and draws into the mover's hand/deck.

## 2. Randomness

All randomness flows through one injectable `random` (session.js:25, set in `begin` session.js:79; defaults to `Math.random`). `now` is injectable too (session.js:80). Tests already seed both (tests/flow.html:34-35; tests/audit/moments.cjs:66,72; tests/audit/hand.cjs:24).

| Draw | When | Code |
|---|---|---|
| Deck shuffle, White then Black | `begin()` / `start`, once per match | session.js:84-85 -> `shuffled()` session.js:45-52 (Fisher-Yates, n-1 calls to `random` per deck) |
| Card draw | every committed move (incl. defended duels), for the MOVER's seat, if its deck is non-empty | session.js:209-210 -> game.js:94 `deck.pop()`; no randomness itself, order fixed at shuffle |
| Chaos die (1-6) | inside the same `draw()` call, only if the drawn card is rank 5 and `!s.awake` | game.js:94, `1+Math.floor(random()*6)`; 6 sets `s.awake=true` for both seats permanently |
| Duel | NO randomness; outcome is deterministic from the two picks and stamina (`STAMINA` session.js:15, resolution session.js:179-181) | |
| World events | NO randomness; a Chaos card played sets `s.mode` (game.js:81) | |
| Opening hands | none: hands start empty (`blank()` session.js:19), first card arrives after each seat's first move | |
| Presentation | none found: no `Math.random` in app/ or screens (grep). Die animation only shows the given value (moments.js:103-117, 186-205) | |
| Unused | `shuffle()` game.js:95 uses `Math.random` directly; session.js does not call it | |

The single stream is consumed in this order: White shuffle, Black shuffle, then one value per dormant Chaos draw. Consequence: anyone holding the RNG seed/state can predict both decks and all future rolls. Fairness options for the design doc: (a) authority-only RNG (server or a trusted host), or (b) commit-reveal of seeds from both players when no trusted authority exists; with (b) the deck order still has to be held by someone, so (b) alone does not hide decks.

## 3. Phases and clocks today

Phases (session.js:5-6, ui-v3.md:41): `idle -> play -> (promote | duel) -> resolving -> (handoff -> play | over)`.
- `begin` sets `play` and `resume()`s the clock (session.js:89-90). Requires both seats' decks full (session.js:76).
- `select(sq)` charges the clock first (session.js:97); a target click either enters `promote` (pawn to last rank, session.js:101-104) or calls `attempt`.
- `promote(piece)`: null cancels back to `play`; clock never stopped (session.js:130-142).
- `attempt` pauses the clock (`pause()` = final `charge()` then `last=null`, session.js:68, 146). If the move is contested in a duel (`contested`, game.js:69) it opens `duel` with `M.fight` (session.js:149-159); otherwise `commit`.
- `duelChoose(n, seat)` alternates attacker then defender each round; at 0 stamina it emits `done` and calls `commit(..., outcome)` (session.js:170-195). No clock runs during a duel.
- `commit` applies `resolveMove`, scores, spends the card, adds increment + Pocket Watch bonus to the MOVER's clock (session.js:208), draws (+ die), computes `ending`, sets `resolving`, emits `move`, `world`, `draw` (session.js:197-235).
- `settle()` (session.js:237-244): only in `resolving`; if called while events are still dispatching it is queued (`settleQueued`, run at session.js:234); then `over` if `M.result` is set, else `handoff` with `{to, army, from, move}`. The TABLE calls it 260 ms after `move` (480 ms with a card, 150 ms reduced motion): table.js:539. So the phase transition is gated by a client animation.
- `reveal()` (session.js:246-255): `handoff -> play`, clears `fresh`, `resume()`s the clock for the new active seat. Triggered by the curtain button "I'm X - reveal" (moments.js:225-230), i.e. a human click. Time on the curtain is free.
- `resign()` (session.js:257-263): only while `play`/`promote`; ALWAYS resigns the ACTIVE seat (`enemy(activeSeat())` wins). moments.js:616-618 uses `activeSeat()` too. Online, the waiting player must be able to resign: needs a seat argument.
- `quit()` (session.js:271-276): resets to `idle`, no result; bumps `generation` so stale events stop.

Clocks:
- Stored in ms per SEAT (`M.clocks`, session.js:20), initial `formats[format][0]*1000` (session.js:86; formats game.js:32: Bullet 60s/+0, Blitz 180s/+2, Rapid 600s/+5; third value is deck size).
- Measured with `now()` = `performance.now()` (monotonic, per-device, not comparable across devices). `last` holds the timestamp of the last charge; `null` means paused.
- `charge(t)` (session.js:55-66) subtracts `t-last` from the ACTIVE seat (`controller(M.s, M.s.turn)`, so Borrow/Swap change whose clock runs), emits `clock`, and on 0 sets `"<enemy> seat wins (middle dot) time"` and `finishMatch()`.
- Runs only in `play` and `promote` (`running()`, session.js:33). Paused in `resolving`, `handoff`, `duel`, `over`.
- Charged lazily: on `select`, `promote`, `resign`, `attempt` (via `pause`), and `tick(nowMs)` from the shell's 200 ms `setInterval` (shell.js:279-282; keeps running in hidden tabs). Flag-fall is therefore detected up to ~200 ms late, or at the next action.
- A flag-fall found in `attempt`'s `pause()` cancels the move (session.js:146).
- Increment is added after the move commits, including after a duel (session.js:208).
Online implications: per-device `performance.now` cannot be the shared truth; `reveal` gating the next clock lets a player stall; an unclocked duel lets either player stall forever; `settle` must not wait for a remote client's animation.

## 4. State an authority must own

Authoritative (must live on the server/host; clients get a redacted view):
- `M.s` engine state: `b`, `turn`, `rights`, `ep`, `mode`, `awake`, `loanMask`, `swapped`, `lastMove` (game.js:35, 68, 81-84, 94). Public.
- `M.hands` (private per seat; public count), `M.decks` (private to all; public count), `M.fresh` (private per seat).
- `M.clocks` (public), `M.scores` (public), `M.phase` (public, but `promote` is a local sub-state of the mover), `M.result` (public), `M.lastMove` (public), `M.fight` minus `choices` (public) and `choices` (private), `M.format`, `M.preset` (public; plus `CM.settings.worlds` which shapes deck validity).
- RNG state (`random`, session.js:25) and the time source (`now`, `last`).
- Per-seat deck lists submitted at start, validated under the match settings.

Mutators in session.js: `begin` (all), `select` (selected; phase promote; via `attempt`), `arm` (held), `promote` (promotion/phase), `attempt` (phase duel, fight), `duelChoose` (fight, then `commit`), `commit` (s, scores, hands, decks, clocks, fresh, result, lastMove, phase), `settle` (phase), `reveal` (phase, fresh, clock), `resign`/`charge`/`tick` (clocks, result, phase), `finishMatch`, `quit`.

Purely presentational or local (never needs syncing): `M.selected`, `M.held` (until the move is sent as `card`), `M.promotion`, the `cover` bus signal (moments.js:62-68), board orientation (`st.view`, table.js:396-407), hand fan state, animations, the `settle` delay, `generation`/`dispatching`/`settleQueued` guards.

Note: `session.js` is DOM-free but not standalone. It needs globals `CM.bus`, `CM.decks`, `CM.settings`, `performance`, and game.js top-level functions (`start`, `legal`, `resolveMove`, `controller`, `contested`, `ending`, `draw`, `side`, `enemy`, `cards`, `formats`). game.js has no exports; tests/engine.cjs:3-4 loads it with `new Function(src + ';return {...}')`. A Node/Worker authority could load game.js + bus.js + session.js the same way with stub `CM.settings`/`CM.decks`.

## 5. Seams for remote play

Least-change ways in:
1. `begin(options)` already injects `random` and `now` (session.js:79-80). Extend options (defaults unchanged) with `decks:{White,Black}` and `format/preset/worlds`, so begin does not read `CM.decks.get`/`CM.settings` (session.js:76, 82, 85) when an authority starts a match from submitted decks and a seeded RNG.
2. A move is already expressible through the public API: `arm(handIndex)`, `select(from)`, `select(to)`, `promote(piece)` (session.js:95-142). An authority can replay a remote intent `{from, to, cardId|null, promo}` by mapping `cardId` to the hand index and calling these, validating with `legal` first. A thin `play(intent)` wrapper would be cleaner and avoid order traps (`arm` after `select` can deselect, session.js:123-126). `duelChoose(n, seat)` already takes a seat and rejects out-of-turn picks (session.js:171); online could buffer the defender's pick so both can choose in parallel without changing the resolution.
3. Phase transitions gated by UI: the authority should call `settle()` itself (no animation wait) and treat `reveal()` as automatic or as "client ready", with a clock policy decided in the design doc.
4. Client side: screens only read `CM.match` and listen to the bus (ui-v3.md:39-46). A remote client can populate `CM.match` from a redacted snapshot and re-emit the same events (`move`, `draw` with `id:null` for the opponent, `world`, `handoff`, `reveal`, `duel`, `clock`, `over`) with an `CM.session`-shaped proxy that forwards `select/arm/promote/duelChoose/resign` as local UI plus outgoing intents.
5. View seat: today the view follows the ACTIVE seat (table.js:9, 396-407 `adoptView`; hand.js:69-70, 499 rebuild for `activeSeat`; moments curtain "Pass to X" moments.js:211 and duel "Hand over the device" moments.js:357). Online needs a fixed local seat: orientation and hand pinned to it, no curtain (or a non-opaque "waiting" state), duel shows "waiting for opponent" instead of the pass view. Introduce this as a mode flag, default off.
6. `resign()` needs an optional seat for the non-active player (session.js:257-263, moments.js:616-618).

Must not change (Pass & Play stays identical):
- `game.js`, `pieces.js`, `card-art.js` and tests/engine.cjs (19 tests) are frozen (ui-v3.md:3).
- Public `CM.session` API and `CM.match` shape (ui-v3.md:39-46), event names, payloads and ORDER (`move` -> `world` -> `draw` in one dispatch, then `settle` -> `handoff`/`over`, then `reveal`), the `settle()` contract and the table's 260/480/150 ms timing (status.md "Integration contracts").
- Clock behaviour: runs in `play`/`promote`, paused in `resolving`/`handoff`/`duel`/`over`; increment and +5 s watch credited to the mover's seat; time result wording.
- RNG consumption order (White shuffle, Black shuffle, then die rolls): tests/flow.html recomputes deck order with `fisherYates(list, rng)` (flow.html:36) and relies on seeded rolls (flow.html:154, 160).
- The handoff curtain, `cover` signal, duel pass view and privacy rule (ui-v3.md:72, 83; moments.js:10-19); `quit()`/`generation` stale-event guard.
- Checks: `node --test tests/engine.cjs`, `node tests/audit/smoke.cjs` (+ `--reduced`, includes flow.html 227 checks), and the per-screen audits listed in docs/status.md. Note flow.html and audits mutate `M.decks` directly after `start` (flow.html:154), so `CM.match` must stay writable in Pass & Play.
