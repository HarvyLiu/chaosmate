# Brief E: collection (deck builder + almanac)
Read `tasks/v3/common.md` first.
Files you own: `app/screens/collection.js`, `app/styles/collection.css`, `tests/audit/collection.cjs`.

## Layout (Hearthstone-style deck builder)
- Header: back (to `params.back`, default title), title "Collection", seat tabs White / Black (default `params.seat`), format/preset summary ("Blitz · Standard · 10-card decks"; link-styled button back to setup when `back==='setup'`).
- Left/main: card grid of `CM.card(id)` (full variant, ~170 px wide on wide, 2 columns on 390 px). Rarity filter chips (All + six rarities with their colours) and a text search. Cards outside the current preset are shown dimmed in a separate "Not allowed in this table" group (still inspectable).
- Right: deck panel (on portrait it becomes a bottom sheet with a handle showing "Deck 8/10"). Contents: deck name ("White's deck"), `n / size` progress bar, per-rank quota bars (`used / max`, coloured), rows sorted by rarity then name: rarity strip, name, `×count`, a remove button (the whole row is the button). "Reset to starter" quiet button (confirm). Status line: "Ready" or why not.

## Interactions
- Click a grid card (or Enter): `CM.decks.add(seat, id)`; on success the card visual dips and a ghost flies to its deck row (≤ 350 ms, FLIP/transform only), the row count ticks; on failure the card shakes 6 px twice (or outline under reduced motion) and the reason from `CM.decks.reason` shows in a toast and in the card's caption.
- Hover a grid card (pointer): lifts 4 px; caption shows "Add · 1/2 copies" or the blocking reason. Each tile has an info button → `CM.inspect(id)`; long-press on touch also inspects.
- Copy counters on tiles (`0/2`), and a "In deck" corner marker when ≥ 1.
- Update via bus `deck`/`settings` without rebuilding the grid (only counters/classes/rows change; rows may be added/removed with FLIP).
- Almanac mode is the same screen with no deck panel when opened from the title's Collection with `params.mode==='almanac'`? — No: keep one Collection screen; the deck panel is always there (titles uses seat White).

## Audit `tests/audit/collection.cjs`
Overflow at five sizes; add until quota → blocked reason shown; remove via row; seat tabs switch decks; filter chips + search narrow the grid; grid card nodes keep identity across add/remove (MutationObserver: 0 removed tile nodes); inspect via info button + Escape restores focus; touch long-press inspect; back returns to setup with deck status updated; reduced-motion run; screenshots at 1440×900, 844×390, 390×844.
