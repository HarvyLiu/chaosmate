# Cards v2 stage 4: UI brief (Here Be Dragons)

Owner: one Sonnet medium agent. Read `AGENTS.md`, then `docs/design/cards-v2.md` sections 2.9 and **8** (the rules as built).
Skills: load `frontend-design:frontend-design` before UI work. Engine, server and `pieces.js` are done: **do not touch
`game.js`, `pieces.js`, `server/`, `app/core/session.js` or `tests/engine.cjs`.** If something there looks wrong, stop and report it.
Files mix CRLF and LF: edit with the Edit tool or Node so each file keeps its line endings. Write non-ASCII in JS strings as
`\u` escapes and grep new and changed files for non-ASCII before you report. Checkpoint at about 50 turns: write notes, report.

## What the engine gives you (all from `game.js`)
- New piece letter `d`/`D` (the Dragon). `chessman('d')` already draws it (own slab base). Promotion never offers it.
- New card `dragon` (Jester, rank 6): "Here Be Dragons". Kind for the help: **Board**.
- Pick phase: `picks()` for card `dragon` returns the bishops the mover may lose (only when the army has two or more);
  the session emits `place` with `kind: 'fuse'` (existing kinds: `place`, `snare`, `convert`).
- Effects in `lastMove.effects` and the session's effect events (public, both seats):
  `{kind:'fuse', at, lost:[knightSq, bishopSq]}` (the knight on `at` became a Dragon, the two squares were emptied),
  `{kind:'burn', at, piece}` (a Dragon burned the pawn on `at` and stayed where it was),
  `{kind:'scorch', at, n}` (a rook's fireball hit the Dragon on `at`; it now has `n` marks, 1 or 2; the rook stays).
- Status in `s.status`: `{kind:'scorch', at, owner, n}` travels with the Dragon. At `n` 2 any piece may capture it.
- A burn and a fireball are moves whose `to` square holds the target while the mover does not move: the table's piece
  motion must not slide the mover onto `to` for them (check `lastMove` / the board after the move; the mover's square still
  holds it).

## Tasks
1. **Table** (`app/screens/table.js`, `app/styles/table.css`): `NAMES` and `LETTER` get `d` ('dragon', 'D'). Scorch marks
   as status badges, the stage 3 **variant B** look (ring under the piece plus a count chip with a flame icon showing `n`):
   ember (`#e0702e`-like, take the token if one exists) at 1, crimson at 2. The approved look is section 2 of
   `docs/review/dragon-mockup.html`; reuse the stage 3 badge code path (`.pc__st`, `.st-ring`, chip), not a new
   component. The `fuse` pick: highlight the offered bishops as the squares to lose (reuse the `convert` pick styling,
   no ghost piece), with an accessible label. A burn and a fireball: no slide of the mover (see above).
2. **Moments and text** (`app/screens/moments.js`): `PIECE` gets `d: 'Dragon'`; effect sentences, e.g.
   "Here Be Dragons: the knight on f3 becomes a Dragon; the knight on b1 and the bishop on c1 leave",
   "The Dragon on d4 burns the pawn on e6", "Fireball: the Dragon on e4 is scorched (1 of 2)" and at 2
   "... (2 of 2): any piece can capture it now". Add `fuse`, `burn`, `scorch` to the table's `NEW_FX` list if they are
   sentences that stand alone (`table.js` around line 769).
3. **FX** (`app/core/fx.js`): rings or a flash for `fuse` (at and both lost squares), `burn` (at), `scorch` (at), in the
   existing FX style and colours; reduced motion as the other effects do it.
4. **Help** (`app/ui/card-help.js`, `app/styles/card-help.css`): `PIECE` gets `d`, the board-token regex accepts `d`/`D`;
   an entry for `dragon`, kind Board, Why and Fine print from cards-v2.md 4.5 **corrected by section 8** (always burns,
   fireballs through pieces, a Dragon may capture a Dragon, bishop pick, needs exactly two knights). Demo on the real
   engine (`simulate()` must accept `place` from `picks()` for `dragon` and apply `fuse`, `burn`, `scorch`): two knights
   fuse, the Dragon burns a pawn, an enemy rook scorches it twice (through a piece), then a bishop takes it. The mini
   board shows scorch badges in the same variant B look. Captions <= 90 chars.
5. **Plate** for `dragon` following `docs/review/plate-brief.md` exactly; draft `docs/review/plates/dragon.svg`, check with
   `node tests/audit/plates.cjs dragon --draft docs/review/plates --out <scratchpad png>` and look at the picture, then
   paste into `card-art.js` in catalogue order. Use the new Dragon chessman geometry for the subject.
6. **Audits:** update counts that change only because there is one more card (44) and one more Jester card (collection
   chips, quotas, help card count, title fan if it counts cards). Add checks: `help.cjs` covers the dragon entry and its
   demo; `table.cjs` (or `fx.cjs`) renders a Dragon with 1 and 2 scorch marks (badge present, crimson at 2) and the `fuse`
   pick highlights; `moments.cjs` checks the three sentences.

## Checks (all must pass; report the counts)
`node --test tests/engine.cjs` (149, untouched) · `node tests/audit/smoke.cjs` and `--reduced` ·
`node tests/audit/{title,table,hand,moments,collection,fx,help}.cjs`. Do not run `tests/audit/online.cjs` or the server
tests (the main session does). Take one screenshot of the table with a scorched Dragon at about 390 px width and one in
dark mode, at low scale, into the scratchpad, and look at them.

## Report
What changed (files), the check counts, the screenshot paths, anything you could not do or check.
