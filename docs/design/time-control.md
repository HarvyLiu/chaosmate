# Time control: Standard (per move) and Classic (game clock)

Status: **approved and built 2026-12-11** (design and setup mockup variant A, `docs/review/time-control-mockup.html`, served over http). Built in the main session after M3 stage 2 (c74b9cd). Section 10 lists what the build settled.

User's request (2026-12-11): "in Time control we should do another kind, like first choose standard which is round base time control, a player should move in 30 seconds or a certain amount of time, and the other one is classic, where its like the timer now, standard will be the default".

## User decisions (2026-12-11)
- **Timeout in Standard:** a random legal move is played for the player.
- **Standard is customizable:** players choose the time per move and the cards per game; default **15 cards** per game (and 30 s per move, from the request). The Bullet/Blitz/Rapid tiers are not used by Standard.
- **Table rules:** the "Standard" preset shows as **Full Table**. The other presets get redesigned later (see section 9), not in this build.
- **Duels:** keep today's timing; Trial by Combat becomes a fighter in M3 stage 4 anyway.

## 1. Model

| Setting | Values | Default |
|---|---|---|
| `clock` (new) | `move` (shown **Standard**), `game` (shown **Classic**) | `move` |
| `moveSec` (new, Standard) | 15, 30, 45, 60, 90 | 30 |
| `deckSize` (new, Standard) | 6, 10, 15, 20, 25 | 15 |
| `format` (kept, Classic) | Bullet 1+0 / Blitz 3+2 / Rapid 10+5, decks 6/10/18 | Blitz |

All four are kept in `CM.settings`, so switching kind remembers both sides. Saved settings without `clock` get `move` (Standard is the default the user asked for); their `format` stays for Classic.

**Deck rules for any size** (`decks.js`): one `deckSize()` (Classic: `formats[format][2]`; Standard: `deckSize`) and rank quotas from the size: up to 6 uses the Bullet row, up to 10 Blitz, up to 18 Rapid, above 18 the Rapid row scaled by size/18 and rounded up (20: 8/6/5/4/3/3; 25: 10/7/6/5/3/3). Quiet Table scales its Rapid row (8/6/4) the same way. So Standard 6 and 10 have exactly Classic Bullet and Blitz quotas, and every preset can fill 25 (checked against the 35-card pool: Quiet Table has 12 Normal, 18 Rare, 12 Epic copies). Drafts are stored per size: the key's format part is `Bullet`/`Blitz`/`Rapid` for Classic (unchanged, no migration) and `Deck15` etc. for Standard. A new size starts from the starter deck.

## 2. Standard rules
- Each ply the mover gets a fresh budget of `moveSec`. Unused time is lost; there is no increment.
- The budget covers the whole decision: choosing a piece and target, arming a card, promotion, and the Drummer Boy `place` phase (stage 2).
- **Timeout:** the game finishes the decision at random: a random legal move with no card (uniform over legal from-to pairs; a promotion becomes a queen); in `promote` a queen; in `place` a random empty square. A random capture may open a duel as usual. One shared `randomMove(s, random)` in `game.js` serves Pass & Play and the server.
- **Pocket Watch:** "bank five seconds" adds 5 s to the mover's **next** budget only (35 s instead of 30 s). Card text unchanged.
- **Duels (kept as today):** Pass & Play stops the timer during the duel. Online each pick runs on the picker's timer, a fresh `moveSec`; a timeout makes a random pick.
- **Handoff curtain:** paused; the budget starts at reveal. **Online settle:** the budget starts after the settle allowance (260 / 480 ms).
- **Borrowed Banners / Treaty:** the budget belongs to whoever controls the ply (`controller(s, s.turn)`); a borrowed ply gets its own fresh budget.
- **Disconnect:** the 120 s grace still decides abandonment; meanwhile the absent seat's timeouts keep playing random moves.

## 3. Classic
Bullet 1+0, Blitz 3+2 and Rapid 10+5 lose on time. Increment and Pocket Watch's 5 s bonus apply at commit, including on the first move.

Since the [December 13 follow-up](match-rule-follow-up.md), both clocks wait while White chooses and completes the opening action. The controller of Black starts spending time when the next turn becomes actionable. Pass & Play starts at reveal, Solo starts after the blocking presentation, and Online uses the usual settle allowance. Rematches use the same rule. Standard still times White's opening.

## 4. Display
- Player bars: in Standard the running seat counts down from its budget (`0:30`); the waiting seat shows its next budget dimmed. Under 10 s the existing low-time style.
- Table label: `Standard · 30 s a move` or `Blitz · 3 + 2` (`CM.settings.label`). Online lobby chips: `Standard · 30 s a move`, `15 cards`, `Full Table`.
- The curtain after a timeout says "Time ran out: a random move was played."
- Collection summary: `Standard · Full Table · 15-card decks`.

## 5. Online and protocol
- `create` settings: `{clock: 'move', moveSec, deckSize, preset, worlds}` or `{clock: 'game', format, preset, worlds}`. `validSettings` accepts only the listed values; `validDeck` uses the room's deck size. The lobby and view carry them.
- `match.js`: in Standard, commit refills the next seat's budget (plus a banked Watch 5 s) instead of adding increment; `flagAt` stays the alarm time, and when it fires the server plays `randomMove` and commits it instead of ending the match. A duel pick timeout picks at random. CPU: one `legal()` scan plus the usual commit and chunked end check, well under 10 ms (confirm with `wrangler tail`).
- `game.js` changes (`randomMove`), so the **engine hash changes**: push to `main` first (Vercel), then `wrangler deploy` with the user's yes. Old clients get `error outdated` as designed.

## 6. Setup UI (mockup)
Time control becomes a two-way choice, **Standard** ("Fixed time per move") | **Classic** ("Game clock"), above:
- Standard: "Time per move" and "Cards per game" rows.
- Classic: today's Bullet / Blitz / Rapid row.

Variant **A (chosen by the user):** both Standard rows are five-option segmented choices, the existing component with the gliding highlight. Variant **B:** − value + steppers, a new kind of component (more values, but a new look and two taps per step). A keeps the one look and is one tap to any value.

A note under the rows: "When time runs out, a random legal move is played for you." Table rules show **Full Table / Quiet Table / House Rules**.

## 7. Tests
- Engine: `randomMove` legal and seeded-deterministic, promotion handled; quotas for every size and preset can be filled (starter deck builds).
- Session (`tests/flow.html`): budget resets each ply, timeout plays a random move, Watch adds to the next budget only, curtain and duel pauses, Classic unchanged.
- Server (`npm test`, `test:int`): settings validation, alarm-driven random move, budget after settle, duel pick timeout, Classic flag-fall unchanged.
- Audits: setup (kind switch, rows, glide, labels at wide/compact/portrait), table (label, countdown), collection (size), online e2e with Standard.

## 8. Build order (after approval and after stage 2 lands)
1. `git pull`; confirm the "M3 stage 2" commit is in.
2. Engine `randomMove` + tests.
3. Settings, decks (size and quotas), session (local Standard) + flow tests.
4. Server protocol, match, view + server tests; regenerate the engine module.
5. Setup, table, collection and online screens + audits.
6. Full suite, `docs/status.md`, commit, push; ask before `wrangler deploy`.

## 9. Later (not in this build): Table rules redesign
User (2026-12-11): the table rules feel boring. Keep **Full Table**; replace the others with:
- **Chaos:** a Chaos world is active from the start. Choosing this rule opens a row below to pick a world or Random; the world is announced when the game starts.
- **Unhinged:** every effect card's effect (Masquerade, Broken Compass, Cold Feet, ...) lasts for the whole game and applies to the whole board; when effects collide, the higher-rarity effect wins.
This changes core rules and needs its own design doc, engine tests and deploy. **Design approved 2026-12-11: `docs/design/table-rules.md`.**

## 10. Build notes (2026-12-11)
- **A missing `clock` means Classic**, not a rejection (amends section 5): a client from before the change can still create a room over HTTP, and its `hello` then gets `error outdated` with the reload message instead of a misleading "settings not allowed". Every room stored before the change is Classic too. Standard rooms store no `format`.
- **Online**, a fallen Standard flag is played by due-time processing at the flag time (`autoPlay` in `match.js`), reusing the normal move and duel-pick paths, so parity and the end check are unchanged. Only entry points that get `random` (hello, intent, alarm) do it; `join` and `dropped` leave it to the alarm, which is already due. At most 8 timeouts per call (both seats away).
- **Duel picks online** get a fresh budget each; the defender's own next budget waits in `fight.keep` and is restored at commit, so a banked Pocket Watch survives a duel.
- **Low time**: in Standard only the running seat's last 10 s show the low-time style (Classic: under 20 s, as before).
- **Online timeouts** show a toast ("Time ran out: a random move was played for you." / "White's time ran out: ..."); Pass & Play shows it in the curtain.
- **Setup at 1280 x 720** had to stay centred without scrolling (title audit), so the wide sizes of the new rows are 50 px (kind) and 40 px (budget and cards).
