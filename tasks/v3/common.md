# Rules for every v3 screen writer

Read: `docs/design/ui-v3.md` (§1 mistakes, §4 layout, §5 tokens, §6 motion, §7 acceptance), the header comments of `app/core/session.js`, `app/core/shell.js`, `app/ui/card.js`, and `app/styles/tokens.css` + `base.css`. Reuse base components (`.btn`, segmented, chips, panels) and tokens; add local custom properties only inside your own CSS.

## Non-negotiables
- Edit only your own files (listed in your brief). If you need something from another file, use the integration hooks below or report it; do not edit it.
- Build DOM once at mount; afterwards update with classes/attributes/text. Never reassign `innerHTML` of a subtree the user may be hovering, focusing or animating. Unmount must remove every bus listener and timer.
- Animate only `transform` and `opacity` (Web Animations API or CSS). Use `CM.motion.reduced()` / `@media (prefers-reduced-motion: reduce)` for the reduced path.
- Hover lifts: stationary hit slot, moving inner visual; hover styling only under `@media (hover:hover) and (pointer:fine)`. Touch gets tap equivalents.
- Every control is a real `<button>`/`<input>` with an accessible name; visible focus ring; Escape closes what it opened.
- Text on the felt must hit WCAG AA contrast. No placeholder copy, no lorem, no emoji.
- Quality bar: this must look like a shipped indie card game, not a web form. Check your screens with screenshots at 1440×900, 1366×768, 844×390 (mobile, touch) and 390×844 (mobile, touch) and iterate until they look right.

## Integration hooks (shared contract between writers)
- Screens: `CM.screens.<name> = {mount(root, params), unmount()}`; navigate with `CM.shell.go(name, params)`.
- Starting a match: `CM.session.start(); CM.shell.go('table')`. Rematch while on the table: `CM.session.start()` — the table and hand must reset on the bus `start` event. Quit: `CM.session.quit(); CM.shell.go('title')`.
- Collection params: `{seat:'White'|'Black', back:'setup'|'title'}`; default seat White, back title.
- **Table (B) provides:** `CM.table = {squareRect(sq) → DOMRect|null, boardRect() → DOMRect|null, handHost() → Element|null}` while mounted (null otherwise). The table hosts the hand by calling `CM.hand.mount(el)` into its hand slot and calls `CM.session.settle()` after a `move`: 260 ms after the event (480 ms if `detail.card`), or immediately under reduced motion.
- **Hand (C) provides:** `CM.hand.mount(container) → {unmount}` and `CM.inspect(id, {actions:[{label, kind, onClick}]})` (large card dialog; used by hand, collection and title). On `handoff`, the hand swaps every face for `CM.cardBack()` synchronously, then drops them (≤ 200 ms) and empties itself. On `reveal`, it rebuilds for the new seat, rises cards in (30 ms stagger) and flips `detail.newest` face-up (400 ms). On a `move` with `detail.card`, it flies that card to `CM.table.boardRect()` centre (≤ 400 ms) and removes it.
- **Moments (D) provides:** `CM.moments = {pause(), howToPlay()}`; the handoff curtain must start rising 180 ms after `handoff` (so the hand has dropped) and must contain no card faces. Promotion picker anchors to `CM.table.squareRect(to)`. Game over offers Rematch (`CM.session.start()`) and Title.
- **Cover signal (added after review):** moments emits `CM.bus.emit('cover', {covered:true, kind:'curtain'|'duel'})` once an opaque full-screen layer fully covers the table, and `{covered:false, kind}` once it has completely gone. The table flips the board only while covered (no hit-testing heuristics). The hand plays its rise-in/flip on the first `cover {covered:false}` after `reveal` (immediately if nothing is covering). During a duel the hand turns every face to a back on `duel` stage `'choose'` when the chooser is not the hand's seat, and the duel layer stays up (Continue disabled) until `handoff` or `over` arrives.
- **Result wording:** `CM.moments.describe(result) → {headline:'White wins', detail:'by checkmate' | 'on time' | 'by resignation' | '<world card name>', army:'Black'|null}`. Table and game-over dialog both use it; never show raw "seat wins (… army)" strings.
- **Title (A)** calls `CM.moments.howToPlay()` and `CM.inspect(id)`; **Setup (A)** links to collection for each seat.

## Report (short)
Files changed, what the screen now does, audit + check results with counts, screenshots taken (paths under `%TEMP%\opencode\v3\`), anything you could not do or need from another writer. Do not commit. Stop any server/browser you start.
Required checks before reporting: `node --test tests/engine.cjs`, `tests/flow.html` (headless Chrome `--dump-dom`), `node tests/audit/smoke.cjs`, and your own `node tests/audit/<name>.cjs`.
