# Cards v2 stage 2: UI brief (Jester rank look, Changeling plate, help, effect copy, audits)

Owner: one Sonnet medium agent. The engine work is done and tested by the main session; do not edit `game.js`,
`app/core/decks.js`, `server/` or `tests/engine.cjs`. Read `AGENTS.md` and the global rules it points to.

## What the engine now has (read, don't change)
- `ranks[6] === 'Jester'` (outside the ladder; never a law). `cards.changeling = [6, 'Changeling', <89-char text>]`. 36 cards.
- Changeling: a normal move, then `applyEffects` trades one random non-king piece of the mover's army with one of the
  enemy's (`swapPairs(n, army)` lists the safe pairs). Its result is `{kind: 'trade', seat, army, a, b}`: `a` was the
  mover's square, `b` the enemy's; after it, the enemy piece stands on `a` and the mover's piece on `b`. Both `a` and
  `b` are `null` when no safe pair was left (only after a defended Trial by Combat duel). The trade mutates `m.s.b` in
  place; `resolveMove` alone returns `lastMove.effects = [{kind: 'trade', army}]` and does NOT trade.
- Online the trade result is public (both seats get the same effect event and board).
- `decks.js`: `LIMITS` has a 7th column (Bullet 1, Blitz 1, Rapid 2); the Chaos preset keeps Jester; cap 1 copy.
  Starter decks now include Changeling.

## Tasks (files you may touch)
1. **Jester look** (approved by the user; copy it from `docs/review/card-help-mockup.html` lines 27-37 and 67):
   harlequin band (crimson `#c2415a` / ink-violet `#3b2a4a` conic diamonds), cream gem, chip dot, help pill gem.
   - `app/ui/card.js`: `RARITY` gains `'jester'`.
   - `app/styles/tokens.css`: `--rarity-jester`, `--jester-ink`.
   - `app/styles/cards.css`: `.rarity-jester` band and gem. `app/styles/collection.css`: chip dot, quota item, deck row.
   - `app/core/fx.js`: `RARITY` list gains `'--rarity-jester'`.
   - Hand gems and law strip gems: find where rarity gems are drawn (`grep -rn "rarity-" app/`), make the 7th rank render.
     (A Jester card is never a law, but the strip must not break if a rank 6 id ever reaches it.)
   - `app/styles/card-help.css` / `card-help.js`: the rank pill (`.ch__pill.rarity-jester .ch__gem`).
2. **Changeling plate** following `docs/review/plate-brief.md` exactly (where plates live, style, size).
   Check it with `node tests/audit/plates.cjs changeling --out <scratchpad png>` and look at the picture.
3. **Help entry** in `app/ui/card-help.js`: kind `Board`; text from `docs/design/cards-v2.md` section 4.5 (Board,
   Changeling: Why / Fine print). Demo must run on the real engine: `simulate()` today only passes hand effects to
   `applyEffects` when `demo.hand` exists, and filters out `place`. Make a `trade` effect apply to the demo's own state
   (`applyEffects({s: n, hands, decks, used}, 'White', [tradeEffect], random)` with the seeded random), so the after board
   shows the trade; `move` events must carry the traded `after` board and the trade result so the mini board animates
   both pieces. Demo idea: "your knight and their rook swap". Choose a board where the seeded draw gives a nice trade;
   captions <= 90 chars. Reduced motion shows Before/After correctly.
4. **Effect copy and FX:** `app/screens/moments.js` `effectText` for `kind === 'trade'` (e.g. "Changeling: e3 and h2
   traded places", and a line for the null case "Changeling: no safe trade"); `app/core/fx.js` `onEffect` for the trade
   (a light touch: both squares flash, existing FX vocabulary only; no new component). Check the table's FLIP motion
   (`app/screens/table.js`) shows both traded pieces moving to their new squares (two pieces change square in one ply);
   fix if a piece pops instead of gliding. `table.js` line ~689 has per-effect toasts; add one only if needed.
5. **Audits:** update hard-coded counts: `tests/audit/help.cjs` (35 cards, kind counts: Board +1),
   `tests/audit/collection.cjs` (35 tiles, rarity chips 6 -> 7, quota list 6 -> 7, kind counts), and any other audit that
   counts ranks or cards (`grep -rn "35\|rarity" tests/audit`). Add a collection check that the Jester chip filters to
   Changeling and that a Chaos-preset deck can hold it.

## Rules
- Files mix CRLF and LF: keep each file's endings (Edit tool or Node, never `sed -i`).
- Write non-ASCII in JS strings as `\u` escapes. Before reporting, grep your changed files for non-ASCII and U+FFFD.
- No new look beyond the approved Jester band/gem; no new component kind.
- Checkpoint at about 50 turns: write notes to this folder (`tasks/cards-v2/stage2-ui-notes.md`) and report.

## Checks to pass (run from repo root)
`node tests/audit/help.cjs`, `node tests/audit/collection.cjs`, `node tests/audit/hand.cjs`, `node tests/audit/table.cjs`,
`node tests/audit/moments.cjs`, `node tests/audit/fx.cjs`, `node tests/audit/title.cjs`, `node tests/audit/smoke.cjs` and
`--reduced`. Do NOT run `tests/audit/online.cjs` (the main session runs it alone). Do not commit.

## Report (short)
What changed (files), the check counts, anything you could not check, and any line where the engine output surprised you.
