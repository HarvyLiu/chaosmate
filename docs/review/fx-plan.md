# M3 stage 3 FX: stage plan (2026-12-11)

Spec: `docs/design/chaos-engine.md` section 5 (direction approved, D8). Mockup: `docs/review/fx-mockup.html` (serve the repo over http, e.g. `python -m http.server 5173`, then open `/docs/review/fx-mockup.html`). The mockup's script is the working prototype of the visuals and every sound; the table under it lists what each event gets.

No rule change: `game.js`, `decks.js` and `server/` stay untouched, so the engine hash is unchanged and **no server deploy** is needed. Vercel deploys the push.

## User decisions (2026-12-11)
- Look: **Wild** (Calm plus the board jolt on Mythic/Legendary casts, worlds, duel wins and mate; 10 capture shards; double world sweep). Reduced motion drops all movement.
- Sound control: **Menu row + title speaker button** now; a real Settings screen later (future item, not this stage).
- Sound **on by default, Medium**.

## What gets built

| File | Change |
|---|---|
| `app/styles/tokens.css` | `--fx-ring` 520, `--fx-trail` 420, `--fx-pulse` 700, `--fx-world` 1100, `--fx-burst` 460 ms, `--fx-ease`. Rarity colours reused. |
| `app/styles/fx.css` (new) | The fx layer classes from the mockup (`.fx`, ring, diamond, trail, comet, glow, wave, shard, sweep, vignette, beam, puff, hatch, float, fly, law light). |
| `app/core/sound.js` (new) | `CM.sound`: WebAudio synth (oscillators, noise, envelopes) with the mockup's sound set; AudioContext made on the first user gesture; `on`, `volume` (Low / Medium / High) stored in `localStorage['cm.sound']`, **not** in `CM.settings`, because online joining swaps `CM.settings` for the room's and sound is personal. Emits `sound` on change. |
| `app/core/fx.js` (new) | `CM.fx`: listens on the bus (`move`, `effect`, `world`, `draw`, `duel`, `over`, `promote` result, `handoff`, `cover`, `quit`, `start`), reads `CM.match.lastMove` for rank and squares, draws into a `.fx` overlay inside `.board` and a table overlay, and calls `CM.sound`. Never touches game state and never delays `settle()` (the table's 260 / 480 / 150 ms stays as is). Clears every running effect on `handoff`, `cover`, `quit` and `start`. |
| `app/screens/table.js` | Adds the two overlay elements; exposes square-to-rect and the anchors fx needs (bars, clock, deck pile, opponent fan, laws rows, objective). The law row lights through a `law` signal instead of fx reading the list. |
| `app/screens/moments.js` | Sound hooks only: die rattle and wake chime in the curtain roll; duel result clash / clank on reveal; world gong when the banner opens (fx owns the board side). |
| Sound control | Match Menu dialog (local and online): a Sound row with Off / Low / Medium / High in the existing gliding choice group. Title: a speaker button beside Fullscreen that toggles mute. Default On, Medium. |
| `index.html`, `tests/*.html` | Load `sound.js`, `fx.js`, `fx.css`. |

## Rules the build keeps
- **Reduced motion:** no transform keyframes at all; fades only; no board-wide wave, rim glow, sweep or jolt. Checked by an audit that reads every running animation's keyframes.
- **Frame budget:** the table audit plays the largest effects (world played, Legendary cast with capture, checkmate) and asserts Long Animation Frame worst < 50 ms (`page.jank`). Effects are capped (at most ~30 elements at once) and removed when their animation ends.
- **Privacy:** a drawn card always flies as a card back with the same sound, so its rarity never shows (Pass & Play draw step, Second Post, online opponent draws). Duel picks make no sound; only the revealed result does. Effects play only for events that are already public. The layer is cleared before the curtain covers the table.
- **Audits:** fx and sound are off under automation (`navigator.webdriver`) unless an audit turns them on, so existing hard-coded counts and frame checks are unchanged. A new fx section in `tests/audit/table.cjs` turns them on.

## Checks
New: fx audit section (each event spawns its effect and cleans up; reduced motion has no transform; draw shows a card back only; handoff clears the layer; sound setting persists and an off setting makes no AudioContext; jank < 50 ms during the largest effects; one screenshot at 390 px). Then the full list from `docs/status.md`: engine, smoke and `--reduced`, title, table, hand, moments, collection, server `npm test` and `test:int`, online e2e (alone). Engine and server are untouched, but the full list runs once before the commit.

## Not in this stage
The fighter (stage 4) gets its own FX moments; statuses (stage 5) get theirs. No new art files, no sound files.
