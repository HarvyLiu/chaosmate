# Table rules redesign: Full Table, Chaos, Unhinged

Status: **approved and built 2026-12-11** (build notes in section 10) (design, section 8 decisions, and setup mockup variant A with a die icon on Random: `docs/review/table-rules-mockup.html`, served over http, e.g. `python -m http.server 5173 --bind 127.0.0.1`). The build waits for M3 stage 2 (Cards A) and the time-control build to land on `main` (both touch `game.js`, `settings.js`, `decks.js`, `setup.js`).

User's request (2026-12-11, recorded in `docs/design/time-control.md` section 9): the table rules feel boring. Keep **Full Table**; replace Quiet Table and House Rules with:
- **Chaos:** a Chaos world is active from the start. Choosing this rule opens a row below to pick a world or Random; the world is announced when the game starts.
- **Unhinged:** every effect card's effect (Masquerade, Broken Compass, Cold Feet, ...) lasts for the whole game and applies to the whole board; when effects collide, the higher-rarity effect wins.

## 1. What exists today (read from the code, stage 2 working tree)
- `CM.settings`: `{format, preset, worlds}`; presets `Standard` (shown "Full Table" after the time-control build), `Quiet Table` (ranks 0-2 only), `House Rules` (every card, only the worlds switched on in a multi-select chip row).
- `CM.decks`: `pool()` and `quotas()` branch on the preset; draft keys are `preset|format|worlds|seat`. `worlds` is part of the key under **every** preset, not only House Rules.
- `game.js`: worlds are rank-5 cards (`duel`, `race`, `hill`, and stage 2's `chaos` Pandemonium). A world can be played only when the table is awake (a drawn world rolled a 6) and no world is in force (`s.mode`). Playing one sets `s.mode`; the world banner moment announces it.
- Stage 2's **Pandemonium** already has a law system: `s.laws` (card ids) are move sources for both sides in `targets()`, `threat()` and `ending()`; `LAWFUL` lists the cards that can become laws (every rank 0-4 card except Watch, Ashen Foal, Banners, Treaty and the four hand-effect cards); a law strip beside the board lists them. **Unhinged is built on this, not beside it.**

## 2. Presets after the redesign

| Stored id | Shown | One line under the row |
|---|---|---|
| `Standard` (kept) | Full Table | The full card pool. A Chaos world wakes when the die rolls a 6. |
| `Chaos` (new) | Chaos | A Chaos world rules from the first move. |
| `Unhinged` (new) | Unhinged | Every move card played becomes a law for both sides, for the whole game. |

The stored id `Standard` stays so Full Table drafts and settings need no migration.

## 3. Chaos
- **Setting:** new `world`: `random` (default) or a world id (`duel`, `race`, `hill`, `chaos`). The House Rules multi-select `worlds` setting goes away.
- **Start:** `start(opts)` takes `{mode}`; a Chaos game starts with `s.mode = world` and, for Pandemonium, `s.laws = []`. `random` is resolved when the match starts (Pass & Play: `Math.random`; online: the server, so neither player knows it from the lobby). The die and `awake` still run but have nothing to wake (see deck rule).
- **Announcement:** the existing world banner plays once when the table first shows, before White's first move (in Pass & Play after the first handoff reveal; online for both seats on the first `update`). The objective card in the right column shows the world from move 1. The lobby summary says `Chaos · Crown Run` or `Chaos · Random world`.
- **Decks (proposed, Q3):** world cards leave the pool (rank-5 quota 0). With a world already in force they could never be played, so they would be dead draws.
- **Pandemonium as the opening world** makes every move card a law for the whole game, stacking: the original "Unhinged" idea in its loosest form. That is fine; Unhinged (section 4) is the stricter, rarity-ranked version.

## 4. Unhinged
- **Rule:** from move 1, every **law card** (Q1) a player plays makes its move for that ply, then becomes a **law**: a standing rule for both sides for the rest of the game. It shows in the law strip.
- **"Effect card" (Q1, proposed):** the law cards are the board-rule cards: every move card (Pandemonium's `LAWFUL` set) **plus Ashen Foal** (any knight that wins a capture leaves a pawn, both sides). Not laws: Pocket Watch (as a standing rule it is only a +5 s increment for both), the hand cards (Second Post, Lost and Found, Pickpocket, Drummer Boy: drawing or discarding every ply empties a 15-card deck or a hand within a few turns, and Drummer Boy would add a placement step to every ply), Banners and Treaty (control cards; a standing loan breaks the "never 3 plies in a row" invariant), and worlds. These still play once, as today.
- **Collisions (Q2, proposed):** each law has a **slot**, the piece its card names. A slot holds one law. A new law **replaces** the slot's law when its rarity is **equal or higher** (so on a tie the newest wins); a lower-rarity card still makes its one move but does not become a law.

| Slot | Law cards (rarity) |
|---|---|
| Pawn | Rain Boots (N), Cold Feet, Leap Year, Long Lunch, Iron Forehead (R), Royal Escort (E), Broken Compass (M) |
| Knight | Moon Courier (N), Stage Fright (R), Ashen Foal (R), Echoing Hooves (E), Moon Ferry (M) |
| Bishop | Silk Slippers (N), Masquerade, Silver Anchor (E), Looking Glass (M) |
| Rook | Tiptoe (N), Castle Stile, Rope Bridge (R), The Bell Tower (L) |
| Queen | Orbital Crown (M) |
| King | Royal Holiday (M) |
| Any piece | Understudy (R), Trapdoor (M) |

  So at most 7 laws are in force (Pandemonium can stack all 23), which bounds the extra `legal()` cost (CPU, design R1) and keeps the law strip short.
- **Worlds still work** under Unhinged (drawn, die, played as today), except **Pandemonium leaves the Unhinged pool**: its rule duplicates the table's, and playing it clears `s.laws`.
- **Engine:** `s.table = 'unhinged'` set by `start(opts)` (separate from `s.mode`, which stays the world). In `resolveMove`, under Unhinged a law card goes through the slot rule; under Pandemonium the existing stacking rule stays. Ashen Foal as a law: the pawn-leaving check reads `card === 'phoenix' || laws has phoenix`. `adds()` in `ending()` is unchanged (a card already in force adds no move; a lower-rarity card still adds its own one-ply move).
- **Hand:** a law card whose slot holds an equal-or-higher law already shows "Plays once" in inspect; one that would replace shows "Becomes a law (replaces Masquerade)". The curtain says "Masquerade is now a law." or "...replaces Silk Slippers."

## 5. Settings, decks and old data
- `PRESETS = ['Standard', 'Chaos', 'Unhinged']`; `clean()` already maps any unknown preset (saved `Quiet Table`, `House Rules`) to `Standard`, so old settings open as Full Table.
- `pool()`: Full Table every card; Chaos without rank 5; Unhinged without `chaos`. `quotas()`: Chaos sets rank 5 to 0; Unhinged caps rank 5 at its world count (3), as House Rules did. All three fill every deck size (Full Table today; the other two only lose cards a quota of 0 or 3 never needed).
- **Quotas after the time-control build** (re-checked on main, 2026-12-11): quotas come from the deck size (up to 6 the Bullet row, up to 10 Blitz, else Rapid, scaled by size/18 above 18); the preset rules above apply after that scaling (Chaos rank 5 = 0; Unhinged rank 5 at most 3). The Quiet Table branch (Normal/Rare raised to 8/6 in the Rapid tier) goes away with the preset. Checked by hand: every preset fills 6, 10, 15, 20 and 25 cards (Chaos at 25 has 31 slots for 25 cards).
- **Draft keys:** the `worlds` part becomes the full world list for every preset (Chaos drafts do not depend on the chosen world, since worlds leave its pool). The format part is `Deck<n>` in Standard time control and the format name in Classic (time-control build). `decks.js` also runs on the server (`makeDecks(settings)`, no storage), so the key and the old-draft copy must not read `worlds` from the settings and must be a no-op without storage.
- **Old drafts (my decision):** on first load, a draft saved under `Quiet Table`, `House Rules` or a narrowed `worlds` key is **copied** to the matching Full Table key **if that key has no draft**, then trimmed by `get()` as usual. (Correction, 2026-12-11: Quiet Table drafts of 11 cards or more can hold 8 Normal or 6 Rare cards, over the Full Table quotas of 7 and 5, so such a draft is cut at the first card past a quota; smaller Quiet Table drafts are valid Full Table prefixes.) When several old keys map to one Full Table key, the first in this order wins: Full Table with a narrowed `worlds`, then House Rules, then Quiet Table. Old keys are left in storage, never deleted. Reason: the friends keep the decks they built; nothing is lost if the copy is wrong.

## 6. Online, engine hash and deploy
- `create` settings: `preset` in `Standard | Chaos | Unhinged`, plus `world` for Chaos. `validSettings` rejects the old presets. The room stores the resolved world at start; the lobby view shows `random` until then; both seats' views carry `s.table` and `s.mode` from the first update.
- The `worlds` field leaves `create`, the room settings and the view; `world` (`random` or a world id) is required with Chaos and absent otherwise. Random is resolved by the server at each match start, rematches included (a new draw each game; Pass & Play the same on every Start).
- A lobby stored before the deploy with an old preset is read as `Standard`. Running matches are unaffected (the preset only shaped the decks at start; their `s` has no `table` field, which reads as Full Table).
- `game.js` (`start(opts)`, slot laws, Foal law) and `decks.js` change, so the **engine hash changes**: push `main` first (Vercel), then `cd server && npx wrangler deploy` **with the user's yes**. Old clients get `error outdated` as designed.
- CPU: worst case is Unhinged with all 7 slots filled plus a full hand at mate; measure with `npm run test:int` (CPU case) and `wrangler tail` after deploy. Seven laws is fewer than Pandemonium's worst case, which stage 2 measures first.

## 7. Tests
- Engine (`tests/engine.cjs`, first): Chaos start for each world (hill/race win conditions live from move 1; Pandemonium laws from move 1); Unhinged slot rule (replace on higher, replace on tie, keep on lower; Ashen Foal as a law for both sides; non-law cards never enter `laws`); check and mate see Unhinged laws; ordinary chess unchanged; the seat-alternation invariant.
- Decks: pool and quotas per preset for every deck size; old-draft copy; unknown preset maps to Standard.
- Session/flow: Chaos announcement before the first move, random world resolved once; law strip and curtain copy under Unhinged.
- Server: settings validation, world resolved by the server, views, parity fuzz with Unhinged and Chaos.
- Audits: setup (three presets, world row show/hide and glide, labels at wide/compact/portrait), table (objective from move 1, law strip), collection (pool per preset).

## 8. Decisions (user, 2026-12-11)

| # | Question | Decision |
|---|---|---|
| T1 | Which cards become laws under Unhinged? | **Move cards plus Ashen Foal** (section 4). Rejected: move cards only; every non-world card. |
| T2 | Collisions and ties | **One law per piece slot; equal or higher rarity replaces, so the newest wins ties.** Rejected: ties keep the first law; everything stacks. |
| T3 | World cards in Chaos decks | **They leave the pool** (rank-5 quota 0); the opening world holds all game. Rejected: they stay and can replace it. |
| T4 | World picker look | **A, the existing world chips, pick-one, Random first, but Random shows a die icon** (a 16 px outlined die face with five pips in `--chaos`, in place of the diamond gem; the worlds keep the gem). The chosen world's rule shows under the row; Random shows "A world is drawn at random and announced when the game starts. World cards leave the decks." Rejected: B, a segmented row (cramped at 390 px; "Pandemonium" overflows). |

### Decisions I made
- Pandemonium leaves the Unhinged pool (its rule duplicates the table's, and playing it would clear `s.laws`).
- Pocket Watch is not a law (as a standing rule it is only +5 s for both players).
- Ashen Foal is Rare and shares the knight slot. The usual equal-or-higher rarity rule applies in both directions.
- Trapdoor and Understudy share an "any piece" slot.
- Old Quiet Table / House Rules drafts are copied to an empty Full Table key, never deleted (section 5).
- Random is the default world.

## 9. Build order (after approval, and after M3 stage 2 and the time-control build are on `main`)
1. `git pull`; confirm both commits are in.
2. Engine: `start(opts)`, Chaos opening world, Unhinged slots, Foal law + tests.
3. Settings (`world`), decks (pool, quotas, keys, old-draft copy), session (start options, opening announcement) + flow tests.
4. Server protocol, match, view + tests; regenerate the engine module.
5. Setup, table (objective, law strip copy), hand inspect, curtain, collection, online lobby + audits.
6. Full suite, `docs/status.md`, commit, push; ask before `wrangler deploy`.

## 10. Build notes (2026-12-11)
Built in the main session (user's choice), in the section 9 order, after M3 stage 2 and the time-control build.
- **Engine:** `start(opts)` takes `{mode, table}`; with no options it returns exactly the old state (no `table`, no `laws`). `SLOT` maps the 24 law cards to `p n b r q k *`; `lawFate(s, card)` returns `{law, replaces, held}` under Unhinged (null elsewhere) and is the one rule for the engine, the hand note and the tests. `resolveMove` sets `s.lastMove.law` (`{replaces}` or null) only under Unhinged for a law card, so the curtain can name a replaced law online too (`s` is public). Ashen Foal as a law reads the law set in `resolveMove`.
- **Opening world:** drawn before the deck shuffles, in `session.js begin()` and in the server's `startMatch`, so the parity tests compare it. `world` {id, opening: true} follows `start` (both seats online); the banner kicker reads "This game's world".
- **Settings:** `world` (`random` default) replaces `worlds`; `CM.settings.worlds` lists the choices (Random first). Old presets read as Full Table.
- **Decks:** the key's worlds part is the constant full list; `adopt()` in `reload()` copies old drafts (a no-op on the server, which has no storage).
- **Server:** `validSettings` drops `worlds`, needs `world` with Chaos and drops it otherwise; the view carries `world` (the room's choice; `s.mode` is the world in force). A stored room with an old preset starts as Standard.
- **UI:** setup world chips (pick one, Random first with the 16 px die, rule note under the row); the law strip and pill show under Unhinged as under Pandemonium; the laws sheet adds the slot rule; touch inspect adds "Becomes a law (replaces X)", "Plays once: X outranks it as this piece's law." or "Already a law."; curtain "Looking Glass is now a law, replacing Masquerade".
- **Decisions I made:** Random draws again for every match, rematches included; in Pass & Play White's clock runs during the opening banner (it can be skipped with a tap); a card that plays once under Unhinged gets no curtain line; the mouse hand (no inspect on click) shows no law note; How to play is unchanged.
