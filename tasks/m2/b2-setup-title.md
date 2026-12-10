# B2: setup and title
Read `tasks/m2/b-common.md` first. Design section 7 "Setup" and "Title"; section 4 "Opening the page again". wrangler port 8792.

## You own
`app/screens/setup.js`, `app/styles/setup.css`, `app/screens/title.js`, `app/styles/title.css`, `tests/audit/title.cjs` (only to add checks; say how many), and the Online-tile expectations in `tests/audit/smoke.cjs` if smoke asserts the tile is locked (change only those lines; say so).

## Build
- **Setup**: unlock the Online tile (drop `is-locked`, `disabled`, the Soon badge, the "coming soon" label); mode tiles become a real choice (`aria-pressed`, glide like the other groups via `CM.motion.glide`). Solo stays locked. With Online selected: time control and table rules stay; the two deck slots become one ("Your deck", White seat); the primary button reads **Create room** (disabled with the same reason pattern when the deck isn't ready) -> `CM.shell.go('online', {mode:'create'})`; a quiet button **Join with a code** beside it -> `CM.shell.go('online', {mode:'join'})` (joining needs no ready deck yet). Pass & Play path unchanged (same DOM, same Start).
- **No server configured** (production today: Vercel auto-deploys `main` to https://chaosmate.vercel.app with an empty `cm-server` meta, and no room server is deployed yet): when `CM.config.server()` is falsy the Online tile stays locked with the sub-line "Not available yet" (no Soon badge text change needed beyond that), Join is unreachable, and the title shows no Return item. If config.js returns a localhost fallback on a non-local origin instead of a falsy value, report it (core is not yours). Add one cheap check (in title.cjs or smoke) that stubs `CM.config.server = () => null` before mounting setup and asserts the tile is disabled while Pass & Play still starts.
- Remember the last chosen mode only for this page load (not persisted).
- **Title**: when `CM.online.stored()` is non-null, add a menu item "Return to room KXRT" (same menu item kind, in the menu column, with the glide marker) that calls `CM.online.resume(); CM.shell.go('online', {mode:'lobby'})`. If resume fails (bus `net` with state `closed` / error), the item disappears. The version text: drop "Online" from "Online and solo coming" (Solo still coming).

## Checks
`node tests/audit/title.cjs` and `node tests/audit/smoke.cjs` (+ `--reduced`) pass; report any count change and why. 390 px + dark screenshots of setup with Online selected and title with the Return item (seed `localStorage['cm.online']` to show it).
