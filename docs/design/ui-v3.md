# Chaosmate UI v3 — design spec

Status: approved direction (illustrated game box, green felt, chess.com-clear board). Mechanics are frozen: `game.js`, `pieces.js`, `card-art.js` plates and `tests/engine.cjs` stay as they are. Everything else in the UI is rebuilt. The old UI is preserved on branch `backup/ui-v2`.
Research notes: `docs/research/ui-v3.md`. Where this spec and the notes disagree, this spec wins (the user asked for a centered board).

## 1. Why v2 felt bad (do not repeat)
- Every click rebuilt the whole screen with `innerHTML`, so hovers, focus and animations restarted. **v3 never re-renders a mounted screen during play.** Squares, pieces and hand cards are persistent nodes updated through classes, attributes and text; inserts/removals animate with FLIP.
- Hover targets moved with the visual (title fan), so the pointer fell off the card and it flickered. **Hit areas are stationary slots; only an inner visual moves.**
- Website chrome (header/footer, underlined links) on game screens. **Game screens are full-viewport, no page header/footer.**
- Board sat left of centre with a big text panel. **Board is centred in the viewport.**

## 2. Files and ownership
Classic scripts (no modules; the game must run from `file://`). One global namespace `CM`.

| File | Owner | Purpose |
|---|---|---|
| `index.html` | foundation | Loads CSS, engine, core, components, screens; contains `#screen`, `#overlay`, `<dialog id="dialog">`, `#toast` |
| `app/core/bus.js`, `app/core/settings.js`, `app/core/decks.js`, `app/core/session.js`, `app/core/shell.js` | foundation | Event bus, persisted settings, deck rules/storage, match controller (no DOM), screen router + dialogs + fullscreen + motion helpers |
| `app/ui/card.js`, `app/styles/tokens.css`, `app/styles/base.css`, `app/styles/cards.css` | foundation | Design tokens, base elements (buttons, chips, segmented control, panels), card frame component |
| `app/screens/title.js` + `app/styles/title.css`, `app/screens/setup.js` + `app/styles/setup.css` | writer A | Title screen, match setup |
| `app/screens/table.js` + `app/styles/table.css` | writer B | Match table layout, board, player bars, side columns, piece animation |
| `app/ui/hand.js` + `app/styles/hand.css` | writer C | Hand fan component, inspect, draw/play animations |
| `app/screens/moments.js` + `app/styles/moments.css` | writer D | Handoff curtain, reveal, chaos roll, world banner, duel, promotion, game over, pause menu |
| `app/screens/collection.js` + `app/styles/collection.css` | writer E | Deck builder and card almanac |
| `tests/flow.html` | foundation | Browser logic checks against the `CM` API (replaces `tests/check.html`) |
| `tests/audit/cdp.cjs` | foundation | Tiny Chrome DevTools Protocol harness (launch Chrome, eval, mouse/touch, viewport, screenshot) |
| `tests/audit/<screen>.cjs` | each writer | Interaction/layout audit for its screen |

Old root UI files (`ui.js`, `binder.js`, `hand.js`, `match.js`, `title.js`, `display.js`, `style.css`, `card-art.css`, `binder.css`, `match.css`, `title.css`, `print.css`, `hand.css`, `cover.svg`, `tests/check.html`, `tests/table.html`) are deleted by the foundation once `index.html` no longer loads them. `kingdom.svg` stays (title art).

## 3. Contracts
### Bus
`CM.bus.on(name, fn) → off()`, `CM.bus.emit(name, detail)`.

### Settings and decks
`CM.settings` `{format:'Blitz'|'Bullet'|'Rapid', preset:'Standard'|'Quiet Table'|'House Rules', worlds:[chaos ids]}`, persisted (`localStorage['cm.settings']`), `CM.settings.set(patch)` emits `settings`.
`CM.decks`: `pool()`, `size()`, `cap(id)`, `quotas()` (per-rank max for current format/preset, same numbers as v2 `binder.js`), `reason(list,id)` ('' or a short human reason), `valid(list)`, `starter()`, `get(seat)`, `add(seat,id)`/`remove(seat,id)` → boolean, `reset(seat)`; emits `deck`. Storage key format identical to v2 so saved decks survive.

### Session (match controller, zero DOM)
State (read-only from screens): `CM.match = {s, hands:{White,Black}, decks:{White,Black}, clocks:{White,Black} (ms), scores:{White,Black}, phase, selected, held, result, lastMove, fresh:{White,Black}, fight, promotion}`.
`phase`: `'idle' | 'play' | 'resolving' | 'handoff' | 'duel' | 'promote' | 'over'`.
Helpers: `activeSeat()`, `armyOf(seat)`, `playable(id)`, `targets()` → `{all:[sq], cardOnly:[sq]}` for the selected piece, `movable(sq)`.
Actions: `start()`, `select(sq)` (select own movable piece, deselect, or move if `sq` is a target), `arm(handIndex | -1)`, `promote(piece)`, `reveal()`, `duelChoose(0|1|2, seat)` (rejected unless `seat` is the current chooser), `start()` returns false unless both decks are ready, `resign()`, `tick(nowMs)`, `quit()`.
Events: `select`, `arm`, `move` `{from,to,piece,captured,gain,card,outcome,promo,army,seat}`, `draw` `{seat,id,roll,awakened}`, `world` `{id}` (Chaos card played), `handoff` `{to, army}`, `reveal` `{seat, newest}`, `duel` `{stage:'choose'|'sealed'|'round'|'done', ...}`, `promote` `{from,to}`, `clock`, `over` `{result}`.
Timing ownership: the session changes state immediately; screens play animations from events. `move` puts the phase in `'resolving'`; the table calls `CM.session.settle()` after its move/card animation (≤ 700 ms, or immediately with reduced motion), which then emits `handoff` or `over`. Clocks run in `'play'` and `'promote'` (choosing a promotion piece is thinking time, as in v2); they pause in `'resolving'`, `'handoff'`, `'duel'` and `'over'`.
All v2 rules carry over: seat-owned hands/clocks/scores through Borrow/Swap, capture credit (en passant, defended duel credits defender, no credit for relocation/respawn/self-loss), Pocket Watch +5 s, increment, Chaos roll on draw, dormant Chaos cards, timeouts, resignation, winner naming on Treaty mate.

### Shell
`CM.screens[name] = {mount(root, params), unmount()}`; `CM.shell.go(name, params)` crossfades screens (View Transition when supported and motion allowed, else instant). `CM.shell.dialog({title, body, actions:[{label, kind:'primary'|'quiet'|'danger', onClick}], dismissible})` → `close()`, animated in/out, returns focus to the opener. `CM.shell.toast(text)`. `CM.shell.fullscreen.{supported(), active(), toggle()}` (tries `screen.orientation.lock('landscape')` on coarse pointers, catches failure). `CM.motion.reduced()`; `CM.motion.flip(elements, mutate)` helper.
`CM.card(id, {variant:'full'|'compact'|'mini'})` → HTML string using `cardFace` art; `CM.cardBack()`.

## 4. Layout
Viewport classes set by shell on `<html>`: `is-wide` (landscape, height ≥ 600), `is-compact` (landscape, height < 600), `is-portrait`.

**Table, wide:** three-column grid `[1fr][board][1fr]`; board centred horizontally and vertically within the space above the hand. `--board: min(100dvh − 2·56px (bars) − 120px (hand peek) − 32px, 100vw − 2·240px − 64px, 760px)`. Opponent bar directly above the board, own bar directly below, both exactly board-wide (name, army tag when it differs from seat, captured points, clock). Left column: menu button, format label, objective card, last 6 moves. Right column: opponent's hidden hand (card backs, count), deck pile with count, last played card. Hand: bottom-centre, fixed to the viewport bottom, ~55% of each card visible at rest.
**Table, compact landscape (phones):** board `min(100dvh − 16px, 100vw − 2·200px)`, centred. Left column: opponent bar (top), own bar (bottom), menu. Right column: objective (top), hand fan (bottom-right, peeking); tapping the hand opens a centred enlarged spread.
**Table, portrait:** opponent bar, board (full width), own bar, hand peeking at the bottom; menu and objective pill on top. One dismissible "Rotate for a bigger table" toast.
**Title:** full-bleed `kingdom.svg`; logo + tagline; menu column: **Play** (primary, largest), Collection, How to play; fullscreen icon top-right; three sample cards fanned on the right (wide) or above the menu (portrait). No website chrome.
**Setup:** one screen: mode tiles (Pass & Play enabled; Online, Solo disabled "Soon"), time control segmented (shows deck size), table rules segmented (House Rules reveals Chaos world toggles), two deck slots (White, Black: card back, count, Edit → collection for that seat), Start (primary). Back to title.
**Collection:** card grid (rarity chips filter) + deck panel (seat tabs, `n/size`, per-rank quota bars, rows with rarity strip/name/×count; click row removes). Click a grid card adds it (fly-to-list); blocked cards dim with their reason visible on hover/focus; inspect via an info button / long-press.

## 5. Visual tokens (in `tokens.css`)
Felt: `#0b2019 #10291f #17382b #1f4a38 #2b5e47`. Cream: `#fffaf0 #fbf1d9 #f1e2bd`. Ink: `#1b2420 #34403a #5c6a61`. Board: light `#ebecd0`, dark `#739552`. Gold `#f4c14f` / `#c8902a`. Chaos coral `#e05a4a`. Rarity: Normal `#8fbf7f`, Rare `#6f9fd8`, Epic `#a77bd0`, Mythic `#4fb3a9`, Legendary `#e7a23b`, Chaos `#e05a4a`.
Highlights: last move `rgba(245,246,130,.55)` overlay; selected `rgba(255,255,51,.5)`; legal dot `rgba(0,0,0,.16)` at 28% of square; capture ring; card-only target gold diamond with ink outline; check red radial glow.
Type: display `"Iowan Old Style","Palatino Linotype",Georgia,serif` weight 800–900 tight tracking; UI `system-ui,"Segoe UI",Roboto,sans-serif`; clocks tabular-nums 700.
Radius: board 6, card 10, panel 14, pill 999. Spacing scale 4 px. Elevation: hard offset edge + soft shadow (`0 4px 0 <dark>, 0 10px 24px rgba(0,0,0,.35)`); never animate box-shadow — use a pseudo-element or a translate.
Buttons: primary gold with a darker bottom edge; hover lifts 1 px, active presses 2 px; quiet = translucent felt; icon buttons ≥ 44 px. Focus ring `3px solid #f4c14f` offset 3 px.

## 6. Motion
Only `transform` and `opacity` animate. Durations: press 100 ms, hover 150 ms, select 150 ms, piece slide 200 ms, card draw/play 320–400 ms, curtain 360 ms, screen change 240 ms, title entrance ≤ 500 ms once. Easing: enter `cubic-bezier(0.05,0.7,0.1,1)`, exit `cubic-bezier(0.3,0,0.8,0.15)`, in-place `cubic-bezier(0.2,0,0,1)`.
Hand hover (pointer devices): hovered card rises fully into view, scale 1.2, rotation 0, top z-order; neighbours shift outward ≤ ¼ card width; 150 ms. Touch: first tap lifts/inspects, Select confirms.
Handoff sequence: piece slides + played card flies to board centre and fades → hand cards drop out (≤ 200 ms) and are removed from the DOM → opaque curtain rises (360 ms) with "Pass to Black", what happened, the drawn card as a face-down card, Chaos die if rolled → Reveal → curtain falls → board is already in the new orientation → hand cards rise in (staggered 30 ms) → newest card flips face-up (400 ms).
Reduced motion: no slides/scales/loops; ≤ 150 ms fades; hover = outline only.
Ambient title motion: slow (≥ 20 s) drift of a cloud/glow layer, idle bob of sample cards ≤ 4 px; paused when reduced motion or tab hidden.

## 7. Acceptance (every writer's audit must check its part)
1. No horizontal overflow at 1440×900, 1280×720, 1366×768, 844×390, 390×844.
2. Table: board fully visible and square; board centre within 8 px of the viewport's horizontal centre (wide and compact); clocks of both players visible without scrolling at every size.
3. No node churn: during hover, selection and a move, square and hand-card elements keep identity (count removed nodes with a MutationObserver: 0 except captured pieces and played cards).
4. Hover stability: moving the pointer 1 px within a hand slot or title card never toggles hover off; the hit slot's bounding box does not change on hover.
5. Frame pacing: during hover and the handoff animation, no frame longer than 50 ms in headless Chrome (rAF deltas).
6. Privacy: while the curtain is up no element in the DOM contains any card face of either hand (only card backs).
7. Keyboard: every action reachable by Tab/Enter/Space/Escape with a visible focus ring.
8. Reduced motion (`--force-prefers-reduced-motion`): flows complete; no transform animations run.
9. Full game flow: title → setup → match → move → handoff → reveal → card select → card move → checkmate/over → rematch/title works, plus the scripted Chaos/duel/promotion paths.
