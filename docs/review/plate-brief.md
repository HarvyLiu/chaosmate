# Card plate style guide and drawing brief

This is the card art style in use for all 27 plates (art pass, 2026-12-10) and the guide for every new card. It overrides section 3 of `docs/design/art-direction.md`.

Goal: redraw card illustrations so they belong to the game's table (felt, cream, gold, chunky outlined chess pieces) while keeping the storybook charm of the current plates. The user rejected sparse "rule diagram" plates: every plate is a real little illustration with a large, characterful subject.

## What you write
One file per card: `docs/review/plates/<id>.svg`. It holds **inner SVG markup only** (no `<svg>` wrapper, no XML header). It is drawn on top of a press-supplied ground inside `viewBox="0 0 160 104"` with `stroke-linejoin="round" stroke-linecap="round"` already set. Do not touch any other file.

- No `id` attributes, `<defs>`, `<use>`, gradients, filters, masks, clip paths, `opacity`, text or `<image>`. Flat fills only (the same card can appear several times on one page).
- Keep each file under about 3 KB. Round coordinates to whole or half units.
- Hex colours only, from the palette below.

## Ground (supplied, do not draw it)
Plate #17382b with a dark checker of #1f4a38 squares, 26 units each, starting at (0,0). You may cover parts of it (a light board square, a floor, a curtain) when the picture needs it.

## Palette
| role | hex |
|---|---|
| outline and darkest ink | #0b2019 |
| gold subject, shade | #f4c14f, #c8902a |
| cream, cream shade | #fbf1d9, #f1e2bd |
| board light square | #ebecd0 |
| board green, highlight green | #739552, #95a961 |
| felt mids | #2b5e47, #1f4a38 |
| chaos red (one small accent at most, optional) | #e05a4a |

Rules: the main subject is gold (or gold + cream). Never put gold directly on #ebecd0 or cream without a #0b2019 outline between them. Detail lines on gold or cream use #0b2019 or #c8902a.

## Drawing style
- Outline every filled shape with #0b2019, `stroke-width` 2 (1.5 to 2.5 allowed). Detail lines 1.5 to 2.5. Nothing thinner than 1.5, nothing smaller than 6 units across.
- Flat colour plus at most one shade tone per shape (e.g. a #c8902a shadow shape on the gold), like the game's pieces.
- **Chess pieces must use the game's own piece geometry** so they match the board. Each piece is drawn in a 64 x 60 box; place it with `<g transform="translate(x y) scale(s)">` and set `fill` and `stroke="#0b2019"` `stroke-width` (≈ 2.2 / s) on the group. Body (shared): `<path d="M22 41h20l1 5 7 4v5H14v-5l7-4Z"/><path d="M19 50h26" fill="none"/>`. Heads:
  - pawn `<circle cx="32" cy="19" r="8"/><path d="M26 28h12c-4 6-3 12 3 17H23c6-5 7-11 3-17Z"/>`
  - knight `<path d="m20 41 5-8 9-6-8 2-6 5-8-6 5-10 9-7 2-9 6 7 8-3c9 10 9 22 2 37H20Z"/>` plus eye `<circle cx="28" cy="20" r="2" fill="#0b2019" stroke="none"/>`
  - bishop `<path d="M22 41c3-5 4-7 3-11-10-7-5-15 7-26 13 11 17 20 7 26-1 4 0 7 3 11Z"/><path d="m36 12-6 10" fill="none"/>`
  - rook `<path d="M15 8h8v8h5V8h8v8h5V8h8v16l-7 5 2 14H20l2-14-7-5Z"/><path d="M23 27h18"/>`
  - queen `<path d="m13 16 10 8 9-15 9 15 10-8-9 25H22Z"/><circle cx="13" cy="15" r="3"/><circle cx="32" cy="8" r="3"/><circle cx="51" cy="15" r="3"/><path d="M23 34h18"/>`
  - king `<path d="M29 3h6v5h5v5h-5v5h-6v-5h-5V8h5Z"/><path d="M32 22c11-11 23-3 16 8l-7 11H23l-7-11c-7-11 5-19 16-8Z"/><path d="M24 35h16"/>`
  Detail paths with no fill need `fill="none"`. You may give a piece props (boots, a mask, a letter, horns) and slight tilt for character.
- **Big subject.** The main subject is 55 to 90 units tall and at least 40% of the width. Its identifying part (piece head, crown, the pun object) sits above y = 52: a fanned hand shows only the top of the plate.
- **Show the rule when the card is a move.** A short move hint: a dashed cream path (`stroke="#fbf1d9"` width 2.5, `stroke-dasharray="5 4"`, `fill="none"`) ending in a gold target diamond about 12 units across outlined #0b2019 (the game's card-target marker). Keep it secondary to the subject. Rule-only and victory cards skip the path.
- **Character over diagram.** Keep the pun (rain boots, a pocket watch, a frog's leap, a lunch cloche...). The picture should be charming at 225 px and still readable at 92 px.
- No skies, moons, stars, mountains or landscapes: scenes sit on the table or board. Small props (curtains, a boat, a stair, water in a bowl) are fine.

## Check your work
Render your cards in the real card frame:

```
node tests/audit/plates.cjs <id,id,...> --draft docs/review/plates --out %TEMP%/opencode/plates/<yourname>.png
```

Then Read the PNG. Left column is hand size (92 px) and the strip a fanned hand shows; right is Collection size. Fix anything unreadable at 92 px, any subject that is small or below centre, and any colour clash. Iterate at least twice. In your report give per card: one line on what it shows, and anything you are unsure about.

## Adding the plate to the game
1. Draft `docs/review/plates/<id>.svg` and check it with the render tool above until it reads at 92 px.
2. Paste the markup, as one line in single quotes, into the `plates` object in `card-art.js`. Key order sets the card numbers, so add new cards at the end and never reorder.
3. Keep every shape inside 0..160 x 0..104. The plate does not clip children for layout, and anything past the edge fails the collection overflow audit.
4. Run `node tests/audit/plates.cjs <id>` without `--draft` to see the live plate, then the collection and hand audits.
