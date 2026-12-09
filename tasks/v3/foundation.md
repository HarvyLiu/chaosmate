# Brief: v3 foundation (core architecture)

Read first: `docs/design/ui-v3.md` (the spec; sections 2, 3, 5, 6 are your contract). Skim `docs/research/ui-v3.md` sections on motion.

## Goal
Replace the v2 UI plumbing with a clean, event-driven core that the five screen writers build on. After you finish, `index.html` runs from `file://`, shows minimal placeholder screens (plain but usable), and a full game can be played through the `CM` API.

## You may create/edit
`index.html`, `app/core/*.js`, `app/ui/card.js`, `app/styles/tokens.css`, `app/styles/base.css`, `app/styles/cards.css`, placeholder `app/screens/{title,setup,table,moments,collection}.js` and `app/ui/hand.js` (minimal, clearly marked `// PLACEHOLDER — owned by writer X`), `tests/flow.html`, `tests/audit/cdp.cjs`, `README.md` (run/check commands only).
You delete: the old root UI files listed in spec §2, once nothing loads them.
Do NOT edit: `game.js`, `pieces.js`, `card-art.js`, `kingdom.svg`, `tests/engine.cjs`, `docs/**`.

## Port faithfully (behaviour reference, then delete)
- `ui.js`, `binder.js`: settings, pool, cap, quotas (Bullet/Blitz/Rapid limits, Quiet Table Rapid 8/6, House Rules chaos cap), starter decks, validation, storage key format `preset|format|worlds|seat` in `localStorage.cmDecks`.
- `match.js`, `hand.js`: seat vs army (`controller`), capture scoring, Pocket Watch, increment, draw + Chaos roll, dormant Chaos, `ending()` + winner naming (Treaty mate credits the seat that moved), duel flow (Strike/Guard/Feint, stamina `hp`, defender holds double KO, both outcomes king-safe via engine `legal`), promotion, resign, timeout. Keep the engine call signatures exactly (`legal`, `resolveMove`, `draw`, `ending`, `contested`, `repel`, `controller`).

## Must deliver
1. `CM.bus`, `CM.settings`, `CM.decks`, `CM.match` + `CM.session` exactly as spec §3 (names, events, phases incl. `'resolving'` + `CM.session.settle()`). Session is DOM-free and deterministic when given a seeded RNG (`CM.session.start({random})`, default `Math.random`; used for shuffle and Chaos die).
2. `CM.shell`: screen router with View-Transition crossfade (fallback instant), dialog (`<dialog>`, animated open/close with opacity+translate, Escape closes when dismissible, focus returns to opener), toast, fullscreen (+ orientation lock attempt with caught errors; `supported()` false hides the control), viewport classes `is-wide|is-compact|is-portrait` kept updated on resize/orientation change, clock loop (rAF or 200 ms interval) calling `CM.session.tick`, pause on `visibilitychange`? (No: clocks keep running in a real game; only paint stops.)
3. `CM.motion.reduced()`, `CM.motion.flip(els, mutate, {duration, easing})` using the Web Animations API, transform-only.
4. `CM.card(id,{variant})` and `CM.cardBack()` + `cards.css`: a redesigned portrait card frame (ratio 5:7) driven by `--card-w`: rarity-coloured band + gem, art window from `cardFace` plates, name banner, rule text (hidden in `compact`, `mini` shows art+name only). Card back: felt green with gold lattice and a chess-knight emblem (CSS/SVG, original). Use spec §5 colours. Text must stay readable at `--card-w: 96px` (compact) and 220px (full).
5. `tokens.css` (all spec §5 tokens as custom properties incl. motion durations/easings) and `base.css` (reset, body felt background, buttons: primary/quiet/danger/icon, segmented control, chip, panel, focus ring, `.visually-hidden`, reduced-motion global guard). Buttons animate transform only.
6. Placeholders so the app is playable end-to-end now: title (Play, Collection), setup (Start), table (8×8 board of buttons using `chessman()`, click-to-move via `CM.session.select`, hand list with arm buttons, plain clock text), moments (plain dialog for handoff/reveal/duel/promotion/over), collection (list with add/remove). Keep them tiny; writers replace them.
7. `tests/flow.html`: open in a browser (served or file) and print `PASS n checks` / `FAIL …`. Port every behaviour checked by the old `tests/check.html` (read it before deleting) through the `CM` API, using a seeded RNG, plus: phase transitions, `settle()` gating, clocks paused outside `'play'`, scores through Borrow/Swap, deck add/remove limits and persistence round-trip.
8. `tests/audit/cdp.cjs`: a reusable module (`require`) exposing `open(url,{width,height,mobile,touch,reducedMotion})`, `eval`, `mouse(x,y,type)`, `tap(x,y)`, `key`, `screenshot(path)`, `frames(ms)` (returns rAF deltas), `mutations(start/stop)` (removed-node count by selector), `close()`. Launch Chrome at `C:\Program Files\Google\Chrome\Application\chrome.exe` headless with a temp profile under `%TEMP%\opencode`, Node ≥ 22 global `WebSocket`/`fetch` (no npm deps). Include `tests/audit/smoke.cjs` that loads index.html, plays e4 e5 through the UI placeholders and asserts no runtime exceptions.

## Checks before you report
- `node --test tests/engine.cjs` (must stay 19/19 untouched).
- `tests/flow.html` passes in headless Chrome (`--dump-dom` via a local `python -m http.server` you stop afterwards, or `file://`).
- `node tests/audit/smoke.cjs` passes.
- Grep: no remaining references to deleted files; no `innerHTML` assignment on a mounted screen root after mount in core code (placeholders may be crude).
Report (short): files created/deleted, the public API summary (exact names, events), check results with counts, anything in the spec you could not satisfy. Do not commit.
