# Brief C: the hand (Hearthstone-style) + card inspect
Read `tasks/v3/common.md` first.
Files you own: `app/ui/hand.js`, `app/styles/hand.css`, `tests/audit/hand.cjs`. You may tune `--card-w` per context inside `hand.css` but not edit `cards.css`.

## At rest
- Cards fanned along a gentle arc, bottom-centre of the hand slot, ~55% of each card visible (the rest below the viewport/slot edge). Spacing `min(cardW·0.9, (slotW − cardW)/(n−1))`; rotation ±2–3° per step from centre; up to 10 cards fit with no paging (remove v2's paging).
- Dormant Chaos cards and cards that can't be played now are dimmed with a small "Dormant" seal; the armed card stays raised ~30% with a gold edge.
- Wide: card width ~150 px (rest), compact landscape ~92 px in the bottom-right slot, portrait ~84 px.

## Hover (pointer devices)
- Each card has a fixed hit slot (its rest footprint, not overlapping neighbours' hit areas more than the visual overlap requires — use the slot spacing as the hit width) that never moves. Inside, the visual rises fully into view, scale 1.2, rotation 0, top z-order; neighbours shift outward ≤ ¼ card width. 150 ms in-place easing. Full rule text visible on the lifted card.
- Moving between cards must never flicker (no gap where no card is hovered); hit areas tile the fan.
- Click (or Enter/Space when focused) arms/disarms via `CM.session.arm(i)`; locked cards open `CM.inspect` with the reason instead.

## Touch / compact
- Tap a card: it lifts and `CM.inspect(id,{actions:[Select or Deselect, Back]})` opens a large card. Compact landscape: tapping the collapsed fan first expands it into a centred overlay spread of larger cards; tap outside collapses.

## Events
- `draw` for the active seat while visible is not expected (draws happen during handoff); on `reveal` rebuild for `detail.seat`: cards rise in (30 ms stagger, 320 ms), `detail.newest` flips from back to face (rotateY, 400 ms) with a brief gold glint.
- `handoff`: synchronously replace every face with `CM.cardBack()` (privacy), then drop them out (≤ 200 ms) and empty the hand.
- `move` with `detail.card`: fly the played card from its slot to `CM.table.boardRect()` centre, scale 1.3, hold 150 ms, fade (total ≤ 400 ms), then remove; remaining cards close the gap with FLIP.
- `arm`/`select`/`start`: update classes only.

## `CM.inspect(id, {actions})`
`CM.shell.dialog` with a large full card (`--card-w` ~260 px, fits 390×844 and 844×390), rarity name, rule, optional extra line, actions. Returns focus to the opener.

## Audit `tests/audit/hand.cjs`
Script a 7-card hand. Checks: 7 cards visible at 1440×900 and 844×390 without overflow; hover each card with 1 px moves → hovered card stays hovered and its slot rect is unchanged; sweeping the pointer across the fan never yields "no card hovered" between adjacent cards; rAF deltas < 50 ms during sweep; click arms; touch tap opens inspect then Select arms; handoff leaves zero faces in the DOM synchronously after the event; reveal flips the newest; played card removed and others reflow with no node churn except the played card; reduced-motion run; screenshots (rest + hover) at 1440×900, 844×390, 390×844.
