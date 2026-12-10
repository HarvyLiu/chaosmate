# F2: Durable Objects, worker, integration test, local evidence
Read `tasks/m2/common.md` first. Design: `docs/design/online.md` sections 1, 2, 3, 4, 5, 8 (CPU, Room integration), 10 (R1, R5). Research (only these): `docs/research/online/websocket-hosts.md` section on Durable Objects / hibernation. F1a and F1b are done: read the header comments of `server/src/match.js`, `view.js`, `protocol.js`, `codes.js` and build on them; do not edit those files (report needed changes).

## You own
`server/wrangler.jsonc`, `server/src/worker.js`, `server/src/room.js`, `server/src/gate.js`, `server/test/room.int.mjs`, `server/.dev.vars` (gitignored; a dummy `GATE_KEY`), and a new section "M2 local evidence (F2)" in `docs/status.md` (only that section).

## First: verify the unverified (before building on them)
Using a throwaway DO in your own scratch folder or an early `room.js`, with `npx wrangler dev --port 8787` from `server/` (check it runs with no login), confirm and record: (1) an alarm set before hibernation fires and wakes the object (log from constructor and `alarm()`); (2) `state.getWebSocketAutoResponseTimestamp(ws)` exists and changes after a `ping`; (3) `setWebSocketAutoResponse` answers `ping` with `pong`; (4) whether `CF-Connecting-IP` is set; (5) `Origin` sent by Node's WebSocket and by a `file://` page (null). Check API names against Cloudflare docs (fetch with WebFetch or the web-fetch agent) for wrangler 4.172 if unsure. If something does not behave as the design assumes, adapt with the smallest change and record why.

## Build
- `wrangler.jsonc`: `main: src/worker.js`, `compatibility_date` current, bindings `ROOM` and `GATE`, migration v1 `new_sqlite_classes: ["Room","Gate"]`, vars `ALLOWED_ORIGINS` (localhost/127.0.0.1 any port), `ALLOW_FILE_ORIGIN` default "0". It must never mention `TEST_HOOKS`.
- `worker.js`: routing for the three endpoints (section 2), Origin check (3.4), protocol check, Gate check before the Room is called, create with up to 8 code retries, CORS for the POSTs.
- `gate.js`: section 3.3 limits, HMAC-SHA-256 IP keys with IPv6 /64, global failed-join budget; fallback shared key when no IP header.
- `room.js`: Hibernation WebSocket API only (`ctx.acceptWebSocket`, `webSocketMessage/Close/Error`), state reloaded from `ctx.storage.get('room')` in the constructor, persisted before replying, socket attachment holds the seat, one alarm = `nextAlarm(room)`, liveness check through the auto-response timestamp, `debug` frames only with `TEST_HOOKS=1` and a loopback upgrade, `deleteAll()` on expiry. Time `performance.now()` around each message handler and log it (needed for CPU numbers).
- `room.int.mjs` (`npm run test:int`): starts `npx wrangler dev --port 8787 --var TEST_HOOKS:1 --var ALLOW_FILE_ORIGIN:1`, waits for it, runs every case in section 8 "Room integration" with Node's global WebSocket, stops wrangler in a `finally`. Use `debug shift` instead of real waits for 30 s / 120 s / 15 min / 4 h cases.

## Local evidence (write into docs/status.md, new section, dated 2026-12-10)
CPU: worst-case move handler ms inside wrangler dev with a full Rapid hand of 18 at mate (and the Node number from F1a), against the 10 ms gate. Alarm wakes a hibernated object: yes/no with how you tested. `wrangler dev` with no login: yes/no. `getWebSocketAutoResponseTimestamp`: exists yes/no. `CF-Connecting-IP` and `Origin: null` behaviour. Say plainly these are local, not production.

## Checks
`cd server && npm test` and `npm run test:int` pass; no wrangler process left running.
