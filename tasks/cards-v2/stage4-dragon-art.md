# Brief: the Dragon chessman (cards v2 stage 4, art only)

Attach the user's reference image (a flat icon of an S-shaped dragon on a slab base) with this brief.

## Goal
Draw the Dragon piece for Chaosmate as one SVG fragment that looks like the reference image, and show it in the mockup page `docs/review/dragon-mockup.html`. Art only: do not touch `game.js`, `pieces.js`, `app/` or `server/`.

## Where it goes
- In `docs/review/dragon-mockup.html`, replace the string assigned to `heads.D` with your drawing. Keep the rest of the page (the large preview, the board-size row beside the knight, the scorch-mark row).
- `heads.D` is drawn by `man('D', side)` inside the same wrapper that `pieces.js` `chessman()` uses for every piece:
  `<svg class="chessman ivory|ink" viewBox="0 0 64 60"><g fill="var(--body)" stroke="var(--edge)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"> ...heads.D... </g></svg>`
  For `D` the page leaves out the shared collared base, so draw your own slab base, as in the reference.
- Later the same string goes into `pieces.js` as the `d` head, so it must work there unchanged.

## Must match the reference
- A bold, thick S-shaped body. The upper curve swings out to the left under the head, the middle runs down to the right, and the lower curve bends back left onto the base.
- A large head on top, facing right: three broad frills swept back to the upper left, an open jaw with jagged teeth on both the upper and lower jaw, and a short slanted eye (a slash, not a dot).
- A small tree-shaped fin in the lower-left hollow of the S, standing on the base.
- A flat, wide slab base with rounded corners.
- A thick, even outline everywhere (the edge colour), with the body colour inside.

## Rules
- Plain SVG `path`, `rect` and `circle` only. No gradients, filters, masks, images, text or new colours: fills and strokes use `var(--body)` and `var(--edge)` (inherited), so the ivory and ink sides both work.
- A `<g transform="...">` is fine if you draw in another coordinate system, but then set `stroke-width` on it so the outline still looks like 2.2 units at the 64x60 scale (for example `scale(.18)` needs `stroke-width="12.2"`).
- A thick tube body can be drawn as the same path twice: first with `stroke="var(--edge)"` and the wider width, then with `stroke="var(--body)"` and a narrower one, both with `fill="none"`. Order the layers so the head and body join without an outline line across the join.
- Fit inside the viewBox: roughly x 12 to 54, y 2 to 56. At the board size it should look about as big and heavy as the knight beside it.
- It must stay readable at 40 px (the phone row).
- ASCII only in the file: no literal non-ASCII characters.

## Check before reporting
1. Open the page in a browser (it works as a local file).
2. Screenshot the large preview and the board-size rows.
3. Put your screenshot next to the reference and go through the list above one item at a time: body shape, head size and direction, the frills, the teeth on both jaws, the eye, the fin, the base, the outline. Fix every difference, then screenshot again. Repeat until nothing on the list differs.
4. Check that the 40 px pieces still read as a dragon, on both light and dark squares.

## Report
- The final `heads.D` string.
- The final screenshots (large preview, and the board-size and scorch rows).
- Any part of the reference you could not match, and why.
