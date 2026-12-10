# Brief B: match table (layout, board, bars, side columns, piece motion)
Read `tasks/v3/common.md` first. You also provide `CM.table` (see hooks).
Files you own: `app/screens/table.js`, `app/styles/table.css`, `tests/audit/table.cjs`.

## Layout (spec §4 — the user explicitly wants the board in the middle)
- Wide: grid `[1fr][board][1fr]` with the board centred horizontally; vertical space = viewport minus hand peek (~120 px). Opponent bar directly above, own bar directly below, both exactly board-wide. Left column: menu button (`CM.moments.pause()`), format label, objective card (current win condition; animates when a world card changes it), last 6 moves. Right column: opponent hidden hand (mini fan of `CM.cardBack()` with count), your deck pile (stacked backs with count), last played card (`CM.card(id,{variant:'compact'})`).
- Compact landscape (phones ~844×390): board fills the height, centred; opponent bar top-left, own bar bottom-left, menu top-left; objective top-right; the hand slot is bottom-right (hand writer renders inside it).
- Portrait: menu + objective pill on top, opponent bar, full-width board, own bar, hand slot at the bottom.
- Board size via CSS custom properties/clamp (no JS resize loops). Board, bars and clocks fully visible without scrolling at all five sizes.

## Board (chess.com clarity)
- 64 persistent square elements in a CSS grid; orientation = the active army at the bottom (flip by changing grid placement under the handoff curtain, never by rebuilding). Coordinates inside edge squares (small, board colours inverted).
- Pieces: `chessman(p)` SVGs as persistent piece elements positioned by square; a move animates the existing piece element with a 200 ms transform slide (FLIP); captures fade/scale the captured piece out (150 ms) then remove it; promotion swaps the piece glyph after the slide.
- States: last move (from+to overlay), selected, legal dot (28%), capture ring, card-only target (gold diamond), check glow on the king of the army to move, hover on movable pieces (piece lifts 3%, cursor pointer), non-movable squares no hover. Clicking: `CM.session.select(sq)`. Optional drag (pointer events, 3 px threshold) that calls select(from) then select(to).
- Keyboard: arrow keys move focus across squares (roving tabindex), Enter/Space selects; `aria-label` per square ("e4, White pawn, legal destination").

## Bars
Name ("White" / "Black", plus "commands Black army" when control is swapped), captured-material points, a large tabular clock. The running clock is highlighted (cream fill, dark text); under 20 s it turns coral and pulses opacity once per second (not under reduced motion). Clock text updates on bus `clock` without re-rendering anything else.

## Hooks
`CM.table = {squareRect(sq), boardRect(), handHost()}` while mounted, `null`-returning methods otherwise. Mount the hand: `CM.hand.mount(handSlotEl)`. After a bus `move`: play the slide, then `CM.session.settle()` at 260 ms (480 ms when `detail.card`), immediately under reduced motion. Reset on bus `start`. Show `M.result` state on `over` (the moments layer shows the dialog). Objective text: `cards[M.s.mode]` rule or "Checkmate the enemy king."

## Audit `tests/audit/table.cjs`
Overflow at five sizes; board square & fully visible; board centre within 8 px of viewport centre at wide + compact; both clocks visible; MutationObserver shows 0 removed square/piece nodes during select + non-capture move (1 removed piece on a capture); hover on movable vs non-movable; keyboard move e2→e4 via arrows/Enter; rAF deltas < 50 ms during a move; reduced-motion run; screenshots at 1440×900, 1366×768, 844×390, 390×844 into `%TEMP%\opencode\v3\`.
