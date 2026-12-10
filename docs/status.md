# Status — UI v3 redesign (milestone complete, awaiting playtest)

Repo: https://github.com/HarvyLiu/chaosmate (public), branch `main`. Old UI preserved on branch `backup/ui-v2`. Vercel: CLI 68.9.0 installed, not linked or deployed (user: finish the game first).

## What exists
- **Engine (unchanged):** `game.js` (27 cards, rules), `pieces.js`, `card-art.js`; `tests/engine.cjs` 19 tests.
- **Core:** `app/core/` bus, settings, decks, session (DOM-free match controller with phases and `settle()`), shell (router with View Transitions, dialogs, toast, fullscreen + orientation lock, viewport classes, clock loop, `CM.motion`). `app/ui/card.js` + `cards.css` card frame.
- **Screens:** title + setup (A), table (B, board centred, persistent DOM, FLIP piece motion), hand (C, Hearthstone-style fan with stationary hit slots, inspect dialog), moments (D, handoff curtain, chaos die, world banner, duel, promotion, game over, pause, how to play), collection (E, deck builder).
- **Spec:** `docs/design/ui-v3.md`; research `docs/research/ui-v3.md`; briefs `tasks/v3/`.

## Checks (run from repo root; all pass at last run)
`node --test tests/engine.cjs` (19) · `node tests/audit/smoke.cjs` and `--reduced` (16, includes `tests/flow.html` 227) · `node tests/audit/{title,table,hand,moments,collection}.cjs` (155 / 120 / 302 / 304 / 79).

## Lessons from this milestone (read before the next one)
- **Frame checks:** headless Chrome on this machine stalls ~350–420 ms in DXGI Present (GPU process) on some frames; a visible window shows 4–21 ms for the same flow. Audits therefore assert main-thread work per Long Animation Frame (`page.jank`, worst < 50 ms) and only log rAF gaps. Don't chase rAF gaps from headless runs.
- **Encoding:** the Windows code page corrupted "…" and "·" into U+FFFD in agent-written files. Write non-ASCII in JS strings as `\u` escapes; grep for U+FFFD before committing.
- **Parallel writers** share one working tree, so mid-run shared-check failures are often another writer's half-finished file; integrate and re-run everything at the end.
- Integration contracts that mattered: `cover` bus signal (moments → table flip / hand rise), `CM.moments.describe` result wording, `settle()` timing (260/480 ms, 150 ms reduced).

## Decisions made
- Rebuilt UI/UX from scratch on an event-driven core; mechanics frozen (user: "machanics can stay").
- Board centred with equal 240 px side columns on wide screens; objective card is the right-column anchor; opponent hand count and deck pile live in the player bars.
- Clocks run during promotion (as v2), pause in resolving/handoff/duel/over.
- Played card is public; its fading copy may remain during the handoff.
- Compact-landscape hand is a vertical cascade of 4 + "+N" opening a two-row spread; portrait hand cards 132 px.
- Collection info button sits in the rarity band (discoverable on touch).

## Open / next
- Portrait (390×844) still has empty space between the bottom bar and the hand; landscape is the recommended phone layout.
- Not tested: real iOS/Android devices, Safari, Firefox, screen readers.
- Next milestones (user's order): online room codes, Solo, tutorial; then Vercel deploy (ask first).
- Token review due (milestone 3+): not yet done; no token totals available in this session.
