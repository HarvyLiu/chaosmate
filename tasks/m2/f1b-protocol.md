# F1b: protocol validation and room codes
Read `tasks/m2/common.md` first. Design: `docs/design/online.md` sections 1 ("Settings and decks"), 2 (all), 3.2, 3.3 (keys only), 8 (server unit: codes, settings/deck validation, protocol schema, `TEST_HOOKS`).

## You own
`server/src/protocol.js`, `server/src/codes.js`, `server/src/blocklist.js`, `server/test/{protocol,codes}.test.mjs`.

## Build
- **protocol.js**: `P = 1`; error codes and close codes as constants; `parseFrame(text)` -> `{ok:true, msg}` | `{ok:false, code:'bad_request'}` with a strict schema per message type (section 2 "Validation"): integers via `Number.isInteger` in range, `card` an own key of `cards` (use `Object.hasOwn`, so `__proto__`, `constructor` fail), `promo` in `q r b n` or null, `deck` an array of such ids with a sane max length, unknown fields dropped, frames over 4 KB rejected (caller closes 1009). `ping` is plain text handled by auto-response, not by you. `validSettings(x)` -> normalised `{format, preset, worlds}` or null, matching `app/core/settings.js` `clean()` normalising but rejecting (not defaulting) bad values. `validDeck(deck, settings)` uses `makeDecks(settings)` from `./gen/engine.js` (F1a writes the generator `server/scripts/gen-engine.mjs`; if `server/src/gen/engine.js` is not there yet when you test, wait and retry with `node scripts/gen-engine.mjs` once the script exists; do not write your own generator). Also a frame token-bucket helper (30 frames per 10 s) as a pure function of stored state and `now`.
- **codes.js**: alphabet of 24 letters (A-Z without I, O), `LENGTH = 4` as one constant, `newCode(randomBytes)` with rejection sampling (bytes >= 240 redrawn) and blocklist re-draw, `parseCode(input)` accepting 4-6 letters case-insensitively with spaces/dashes stripped, else an error carrying the exact copy "Codes use the letters A to Z except I and O". `newToken(randomBytes)` (128-bit base64url) and `hashToken(token)` (SHA-256 hex via `crypto.subtle`, available in Workers and Node 22).
- **blocklist.js**: a short list of rude 4-6 letter words in the alphabet (keep it inoffensive to read: store them ROT13 or reversed with a comment saying so).

## Checks
`cd server && node --test test/protocol.test.mjs test/codes.test.mjs` pass (uniformity: chi-square or max deviation bound over e.g. 240k letters); the test that `server/wrangler.jsonc` does not contain `TEST_HOOKS` lives in your protocol test (skip cleanly if the file does not exist yet, F2 writes it). Then `npm test` once at the end.
