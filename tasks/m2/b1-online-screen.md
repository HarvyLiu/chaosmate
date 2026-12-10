# B1: online screen (create, join, lobby)
Read `tasks/m2/b-common.md` first. Design section 7 "Online screen", "Needs user approval" item 1 (approved), Q2 (code as plain display-serif text, no tiles). wrangler port 8791.

## You own
`app/screens/online.js` (new, `CM.screens.online`), `app/styles/online.css` (new), `index.html` (only: the `online.css` link and `online.js` script tag, after the existing screen tags), and in `app/screens/collection.js` only the back-navigation lines (~108-110, ~388) so `back: 'online'` shows "Room" and returns with `CM.shell.go('online', {mode:'lobby'})`; collection audit count unchanged.

## Build
- Params: `{mode: 'create'|'join'|'lobby'}`; reached from setup (B2 calls `CM.shell.go('online', {mode})`) and from the title "Return to room" (B2 calls `CM.online.resume(); CM.shell.go('online', {mode:'lobby'})`).
- **Create**: calls `CM.online.create(CM.settings.values(), CM.decks.get('White'))`; then a panel with the code in the display serif at large size (`aria-label` spells letters), **Copy** (quiet; Clipboard API with a fallback, toast "Code copied"), "Share this code with your friend", settings summary (format, clock, preset, worlds), expiry countdown from `lobby.expiresAt`, **Cancel** (leave, back to setup), **New code** (quiet: leave then create again with the same settings).
- **Join**: the code field (approved new kind: one 4-6 char field, display serif, wide letter spacing, cream on felt, gold focus ring; `autocapitalize="characters"`, `autocomplete="off"`, `inputmode="text"`, `spellcheck="false"`, a visible label), **Join** (primary), inline error line (`aria-live`). Client-side check uses the same rule as the server parse (4-6 letters, no I/O, spaces/dashes stripped) with the copy "Codes use the letters A to Z except I and O".
- **Lobby** (both seats): settings summary, own deck slot (card back, `n / size`, status, **Edit deck** -> `CM.shell.go('collection', {seat: <own seat>, back: 'online'})` and back again), **Ready** (sends `CM.online.ready(CM.decks.get(seat))`), status lines "Waiting for your friend", "Friend joined — choosing a deck", "Starting". When the match starts (bus `start` with `online: true`) go to the table.
- **Error copy** for every code in design section 2 (`bad_request, protocol, bad_settings, bad_code, not_found, rate_limited, bad_token, not_your_turn, illegal, stale, bad_deck, server`) plus network failure and `closed` reasons (`expired, abandoned, left`). Export it as `CM.online.copy(code)`? No: core is not yours. Export `CM.screens.online.copy(code)` and tell B3/B4 to use it. `protocol` shows "This page is out of date — reload". `rate_limited` includes the retry wait.

## Checks
Existing suite unchanged; a manual two-page run against wrangler dev (create, read code, join on page 2, both ready, table appears on both); 390 px + dark screenshots of create, join (with an error showing) and lobby.
