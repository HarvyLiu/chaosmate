# Brief A: title screen + match setup
Read `tasks/v3/common.md` first.
Files you own: `app/screens/title.js`, `app/styles/title.css`, `app/screens/setup.js`, `app/styles/setup.css`, `tests/audit/title.cjs`. You may add original SVG art inline in your JS/CSS; `kingdom.svg` is read-only background art.

## Title — must feel like a game's main menu, not a website
- Full-bleed `kingdom.svg` (cover, anchored so the castle and moon stay visible at every viewport incl. 390×844 and 844×390). A dark gradient scrim behind the menu for contrast.
- Logo "Chaosmate" as a real wordmark: display face, heavy, tight tracking, a subtle carved/ink look (layered text-shadows or SVG), with tagline "Chess, with a wild card." Not rotated text with a coral shadow.
- Menu column: **Play** (primary, clearly the largest), Collection, How to play (`CM.moments.howToPlay()`). Fullscreen icon button top-right (`data-fullscreen`; hidden when unsupported). Small version text bottom-right: "Local playtest · Online and solo coming".
- Three sample cards (`CM.card(id)`: boots, mask, duel) as a fanned trio on the right (wide) / above the menu (compact & portrait, smaller). Each card sits in a fixed, non-overlapping hit slot; on hover the inner card lifts and straightens (150 ms, in-place easing); click/Enter opens `CM.inspect(id)`. Idle: each card bobs ≤ 4 px on a slow, offset loop.
- Entrance once per page load (not on every return to title): logo fades/rises 12 px (≤ 500 ms), menu items stagger 40 ms, cards deal in. Ambient: one slow (≥ 20 s) drifting mist/glow layer. Everything stops under reduced motion; ambient pauses when `document.hidden`.
- Keyboard: Play focused on first load; arrow keys move between menu items.
- The previous title jittered because the hovered card's hit box moved and overlapped neighbours. Prove that is fixed (audit check 4 in spec §7).

## Setup — one screen, no dialogs
- Header: back button (to title), title "New match".
- Mode tiles: Pass & Play (selected, "2 players · one device"), Online ("Soon"), Solo ("Soon") — disabled tiles look intentionally locked, not broken.
- Time control: segmented Bullet 1+0 / Blitz 3+2 / Rapid 10+5, each showing "N-card decks".
- Table rules: segmented Standard / Quiet Table / House Rules with a one-line description; House Rules reveals toggle chips for the three Chaos worlds (at least one stays on).
- Decks: two deck slots (White, Black) showing a card back, "n / size", status (Ready / Incomplete — reason), and "Edit deck" → `CM.shell.go('collection',{seat, back:'setup'})`.
- Start match (primary, large, bottom-right on wide, full-width bottom on portrait): disabled with a reason when a deck isn't ready; otherwise `CM.session.start()` then `CM.shell.go('table')`.
- Changing format/preset updates deck status live (bus `settings`/`deck`).

## Audit `tests/audit/title.cjs`
Using `tests/audit/cdp.cjs`: overflow at all five sizes; hover on each sample card with 1 px pointer moves keeps hover and the slot rect constant; rAF frame deltas during hover < 50 ms; inspect opens and Escape closes with focus restored; Play → setup → change format → Start reaches the table; disabled Start when a deck is short (simulate by removing a card through `CM.decks.remove`); reduced motion run completes; screenshots of title + setup at 1440×900, 844×390, 390×844 into `%TEMP%\opencode\v3\`.
