# M2 stage 2: rules for every writer

Spec: `docs/design/online.md` (approved). Read the sections your brief names; don't read the research notes unless the brief says so. Mode: balanced.

## Skills
Load with the Skill tool before you start: foundations (F*) `engineering:system-design` and `engineering:testing-strategy`; UI (B1-B4) `frontend-design:frontend-design`; e2e (B5) `engineering:testing-strategy`. Follow their verification steps; report any check you could not run.

## Non-negotiables
- Edit only the files your brief owns. Need something elsewhere? Report it; don't edit it. Other writers work in the same tree at the same time, so a failing shared check mid-run may be someone else's half-finished file: re-run before blaming your code.
- `game.js`, `pieces.js`, `card-art.js` are frozen. Pass & Play must behave exactly as today.
- Non-ASCII in JS/HTML strings as `\u` escapes (Windows code page corrupted them before). Before reporting, `grep -rn $'\xEF\xBF\xBD'` your files: zero hits.
- Keep each file's line endings; edit with the Edit tool or node, never `sed -i`.
- No Cloudflare login, account, `wrangler deploy` or `wrangler login`. `wrangler dev` only (it runs locally with no account). Never `npm install` anything new (wrangler is already in `server/node_modules`).
- Stop every `wrangler dev`, Chrome and node process you start (by PID). Do not commit, stash, reset or switch branches.
- Each long-running process in the background; no command over ~2 min in the foreground.
- Ports for `wrangler dev`: F2 8787, B1 8791, B2 8792, B3 8793, B4 8794, B5 8787 (B5 runs alone). Pass `--port`.

## Shared contracts (fixed here so parallel writers agree)
- **Protocol:** design section 2, exactly (message names, fields, error and close codes, `p=1`).
- **View** sent to seat X (design section 1 table), as JSON:
  `{s, hand: [ids of X], handCount: {White, Black}, deckCount: {White, Black}, fresh: bool (X's own), clocks: {White, Black} (ms left as of 'now'), running: 'White'|'Black'|null, scores: {White, Black}, result: string, lastMove, format, preset, worlds: [ids], phase: 'play'|'duel'|'over', fight: null | {...session.js fight fields except choices, sealed: bool}}`.
  `s` is the engine state object as-is (`b`, `turn`, `mode`, `awake`, `loanMask`, `swapped`, `lastMove`, castling/ep fields...).
- **Events** in `update.events`: `[{name, detail}]` with the same names and detail payloads session.js emits today (read session.js for each), redacted per design section 1 "Event redaction". A match start is `update` with events `[{name:'start', detail:{format, preset, online:true}}]` and `v` = 1 for the first match of a room (+1 after that).
- **Results** use session.js wording; abandonment is `'<Seat> seat wins · abandoned'` (check the exact separator session.js uses for its own results and match it).
- **Client API** (F3 builds, B* use): `CM.online = {create(settings, deck), join(code), ready(deck), resume(), leave(), state(), stored()}`; bus event `net` `{state: 'connecting'|'lobby'|'playing'|'reconnecting'|'closed', code, seat, lobby, error}` where `error` is `{code, message}` or null. `stored()` returns the fresh `cm.online` entry or null (title uses it). `CM.session` gains `attach({seat, send})`, `detach()`, `receive(msg)`; `CM.match.seat` is null in Pass & Play.
- **Server URL:** `CM.config.server()` (F3, design section 6 last paragraph).

## Existing checks (from `docs/status.md`, run from repo root)
`node --test tests/engine.cjs` (19) · `node tests/audit/smoke.cjs` and `node tests/audit/smoke.cjs --reduced` (16 each, includes flow.html 227) · `node tests/audit/{title,table,hand,moments,collection}.cjs` (156 / 120 / 302 / 304 / 79). Counts must not change unless your brief says so.

## Report (your final message; short)
Files changed · what works · each check with its pass count (quote failures as printed) · what you could not do or verify · anything another writer must know. No recaps, no full files.
