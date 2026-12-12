# Brief: status badges mockup (cards v2 stage 3)

**Goal.** One static HTML mockup, `docs/review/status-badges-mockup.html`, that shows two candidate looks for piece status badges on the **table board** (the real match board, not the help mini board), so the user can pick one. Nothing else changes.

**Skills.** Load `frontend-design:frontend-design` before starting. Follow the project rule "each project keeps one look": reuse the table's tokens, board colours and `chessman()` pieces; no new fonts or palette.

**Read first (only what you need):**
- `docs/design/cards-v2.md` sections 2.1-2.7 (what each status means).
- `docs/review/card-help-mockup.html`: the approved mini-board badges (`BADGE` svgs near line 227, `.mb__b` CSS near line 126). Variant A must grow from these.
- `app/styles/table.css`, `app/styles/tokens.css` (or wherever the tokens live), and how the board squares and pieces are drawn in `app/ui/table.js`. Load `pieces.js` for `chessman()` the same way the existing mockups do (look at `docs/review/fx-mockup.html` or `law-strip.html` for the pattern).

**Statuses to draw** (each on a plausible piece, on one 8x8 board in a mid-game position):
| Status | Card | Piece | Shows |
|---|---|---|---|
| shield | Tin Soldier | any non-king | turns left (2, 1) |
| cloak | Red Cloak | any non-king | "this turn" (no number) |
| duckling | Ugly Duckling | pawn | captures 0/1 of 2 |
| blunder | Blunderbuss | king | turns left (5..1) |
| charm | Love Potion | queen | turns left |
| follower | Love Potion | converted piece | small mark, no number |
| plague | Plague Rat | pawn/knight/rook | turns until death (3..1); two-colour urgency at 1 |
| snare | Snare | an empty square, owner's view only | a square marker, not a piece badge |

Also show one piece with **two** statuses (e.g. shield + plague), and the badge next to the existing marks it must not clash with: last-move tint, selected piece, gold target diamond, check glow.

**Variants (side by side or tabbed):**
- **A, corner pill** (recommended in the question): the mini-board pill in the square's top-right corner, colour per status, icon plus count; a second status stacks below it.
- **B, base ring**: a coloured ring under the piece plus a small count chip at the bottom edge.
Each variant at desktop board size and at 390 px phone width (two boards per variant, or a width toggle). Add a short legend per variant: status name, colour, icon. Colours must stay readable on both light and dark squares and must differ from the existing gold diamond and red check glow.

**Rules for the file:** self-contained HTML; it may load repo scripts by relative path (served over http from the repo root). Write non-ASCII as `\u` escapes in JS and HTML entities in markup. No changes to any other file.

**Check before reporting:** open it in the built-in browser (serve the repo with `python -m http.server 8899` from the repo root, run it in the background, and stop it when done), confirm no console errors, take one screenshot at 1280 px and one at 390 px (scale 0.5), save them as `docs/review/status-badges-desktop.png` and `docs/review/status-badges-phone.png`.

**Report (short):** the file paths, one line per variant on what it looks like, anything you could not check. Checkpoint at about 50 turns.
