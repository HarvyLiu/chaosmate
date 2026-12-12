# Cards v2 stage 3: cards brief (plates, help, collection and hand audits)

Owner: one Sonnet medium agent. Read `AGENTS.md`, then `tasks/cards-v2/stage3-engine-facts.md` (what the engine gives you).
Skills: load `frontend-design:frontend-design` before UI work. Another agent works on the table at the same time
(`table.*`, `moments.*`, `fx.*`, `table.cjs`, `moments.cjs`, `fx.cjs`): do not touch those files.

## Files you may touch
`card-art.js`, `app/ui/card-help.js`, `app/styles/card-help.css`, `app/screens/collection.js`,
`app/styles/collection.css`, `app/ui/hand.js` and `app/styles/hand.css` (only if a count or a status-card case needs it),
`docs/review/plates/` (drafts), `tests/audit/help.cjs`, `tests/audit/collection.cjs`, `tests/audit/hand.cjs`,
`tests/audit/title.cjs` (counts only).

## Tasks
1. **Seven plates** (tin, cloak, duckling, blunder, snare, potion, plague) following `docs/review/plate-brief.md` exactly
   (storybook subject drawn with the game's chessman geometry, felt checker, table palette, everything inside 160 x 104).
   Draft each in `docs/review/plates/<id>.svg`, check with `node tests/audit/plates.cjs <ids> --draft docs/review/plates
   --out <scratchpad png>` and look at the picture, then paste into `card-art.js` in catalogue order.
2. **Help entries** in `app/ui/card-help.js` for the seven, kind `Status`. Why and Fine print from
   `docs/design/cards-v2.md` section 4.5 (Status); correct them against the facts file and section 7 where they differ
   (e.g. Red Cloak forces only when an ordinary move can capture; Love Potion has no pick on a checking move; Snare is
   placed after the move). Demos run on the real engine (`simulate()`): extend it so status cards work: `move` steps with
   a card get `place` from engine `picks()` (generalise today's Drummer-only `placements` path: a step's `place` must be
   one of `picks(state, i, j, promo, card)`), and apply every effect kind in the facts file. Ugly Duckling's grow needs
   the seeded random. The mini board draws statuses from the state with the **same variant B look** the table uses
   (ring plus count chip; snare as variant A's dashed square), copied from `docs/review/status-badges-mockup.html`;
   replace the old corner pills the mockup-era code used, if any reached `card-help.js`. Captions <= 90 chars. Demo ideas
   in section 4.5; Plague: your knight is infected, jumps next to their pawns, they catch it, then fall.
3. **Collection and hand:** the Status kind chip now counts 7; the Movement piece row is unchanged. Rarity chips: Rare,
   Epic, Mythic and Jester counts grow. Make sure the info panel and the hand's inspect show the new cards' help.
4. **Audits:** update hard-coded catalogue counts (43 cards; kind counts Movement 23, Status 7, Board 3, Hand 3, Tempo 3,
   Worlds 4 = 43; check the real numbers with Node) in `help.cjs`, `collection.cjs`, `hand.cjs`, `title.cjs`; add a help
   check that each status demo shows its badge on the mini board.

## Rules
- Files mix CRLF and LF: keep each file's endings (Edit tool or Node, never `sed -i`). Write non-ASCII in JS strings as
  `\u` escapes; grep your changed files for non-ASCII and U+FFFD before reporting.
- No look beyond the approved mockups and plate brief.
- Checkpoint at about 50 turns: write notes to `tasks/cards-v2/stage3-cards-notes.md` and report; the main session decides
  whether to continue.
- Never git stash, reset, commit or switch branches; other agents share this folder. Stop any server you start.

## Checks to pass (repo root)
`node tests/audit/help.cjs`, `node tests/audit/collection.cjs`, `node tests/audit/hand.cjs`, `node tests/audit/title.cjs`.
Do NOT run `tests/audit/online.cjs`. Save the plates contact sheet png path in your report.

## Report (short)
Files changed, check counts, the contact sheet path, anything not checked, any engine output that surprised you.
