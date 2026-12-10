# Websocket hosts: PartyKit / PartyServer and Cloudflare Durable Objects

Research notes for Chaosmate M2 (online room codes). Sources fetched 2026-12-10.
Anything not seen in a source is marked UNVERIFIED.

## 0. Status of PartyKit (read first)

- The hosted PartyKit platform is gone. Timeline from the migration guide:
  9 Oct 2026 no new projects; 16 Oct 2026 deploys turned off; 23 Oct 2026 hosted
  platform shut down and room data deleted; 23 Oct 2026 `npx partykit deploy` to
  your own Cloudflare account also stops working.
  Source: https://docs.partykit.io/guides/migrate-to-partyserver/
  and banner on https://docs.partykit.io/ and
  https://docs.partykit.io/guides/deploy-to-cloudflare/
- Successor: PartyServer (npm `partyserver`), "runs as a plain Cloudflare Worker with
  Durable Objects in your own Cloudflare account"; deploy with wrangler, configure
  with wrangler.jsonc, pay Cloudflare directly. Clients can keep using `partysocket`.
  Source: https://docs.partykit.io/guides/migrate-to-partyserver/
- So the real choice is: Cloudflare Durable Objects (DO) directly, or DO through the
  PartyServer helper library. Both are the same platform, limits and bill.

## (a) Free tier, cost, and whether Free can run Durable Objects

Can the Free plan run DOs? Yes.
- "Durable Objects are available both on Workers Free and Workers Paid plans."
  Free plan: only SQLite-backed DOs. Exceeding a free limit makes further operations
  of that type fail with an error; daily limits reset 00:00 UTC.
  Source: https://developers.cloudflare.com/durable-objects/platform/pricing/
- PartyServer guide repeats: "The Workers free plan includes SQLite-backed Durable
  Objects." Source: https://docs.partykit.io/guides/migrate-to-partyserver/

Free plan DO limits (pricing page):
- Requests: 100,000 / day (includes HTTP requests, RPC sessions, WebSocket messages,
  alarm invocations). Outgoing WebSocket messages are not charged; incoming WebSocket
  protocol pings are not charged. For billing, incoming WebSocket messages count at
  20:1 (100 messages = 5 requests). Whether the 20:1 ratio also applies to the Free
  daily cap is not stated: UNVERIFIED (assume 1:1 to be safe).
- Duration: 13,000 GB-s / day. Billed on 128 MB regardless of real use, so
  13,000 / 0.125 = 104,000 s, about 28.9 hours of non-hibernating object time per day
  (my arithmetic from the stated figures).
- SQLite storage on Free: 5 million rows read / day, 100,000 rows written / day,
  5 GB total stored.
  Source: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Limits page: 100 DO classes on Free; 5 GB storage per account on Free; WebSocket
  received message max 32 MiB. Storage per object: table says 10 GB, but the FAQ on the
  same page says 1 GB on Free (page contradicts itself; irrelevant at our size).
  Source: https://developers.cloudflare.com/durable-objects/platform/limits/
- Workers Free: 100,000 requests/day (Error 1027 when exceeded), 10 ms CPU per HTTP
  request, 128 MB memory. A WebSocket upgrade counts as one Worker request; WebSocket
  messages routed through a Worker do not count as requests. Static asset requests
  are free and unlimited.
  Sources: https://developers.cloudflare.com/workers/platform/limits/
  https://developers.cloudflare.com/workers/platform/pricing/
- DO CPU per invocation on Free: UNVERIFIED. The DO limits page says 30 s default
  (each incoming request or WebSocket message resets it), but its FAQ says DOs have
  "the same per invocation CPU limits as any Workers do", and Workers Free is 10 ms.
  A chess-move validation should be well under 10 ms, but measure it.

Paid plan (only if ever needed): Workers Paid includes DO 1 million requests/month
+ $0.15/million, 400,000 GB-s/month + $12.50/million GB-s; SQLite rows and storage
included amounts listed on the pricing page. The Workers Paid base subscription price
was not in the saved sources: UNVERIFIED.

Expected use for two friends, a few matches a week (estimate, not measured):
- Per match: 2 socket upgrades + a few hundred incoming messages (moves, card plays,
  duel picks, pings handled by auto-response) + a few storage writes per move.
- That is well under 1% of 100,000 requests/day and 100,000 rows written/day.
- Duration: with hibernation, only handler time counts. Even with no hibernation, a
  60 min match is 3,600 s x 0.125 GB = 450 GB-s, about 3.5% of the daily 13,000.
- Expected cost: $0 on the Free plan. Risk on Free is a hard failure (not a bill) if a
  bug loops messages or writes; cap message rate per connection in the server.

## (b) Authoritative server, hidden information, reconnects, hibernation

Holding full state and sending per-player views: yes.
- A DO is a single-threaded object addressed by name; "A single Durable Object
  instance can coordinate between multiple clients (for example, chat rooms or
  multiplayer games)". Each socket is an individual WebSocket the server calls
  `send()` on, so the server can send seat A only A's view and seat B only B's view.
  Source: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- PartyServer: `onConnect`, `onMessage(connection, message)`, `getConnection(id)`,
  `getConnections(tags)`, `broadcast(msg, exclude)`; a connection "is a standard
  WebSocket" with `id`, `tags`, and `state` (up to 2 KB via `setState()`). Use
  per-connection `send()` for private views; never `broadcast()` a full state.
  Source: https://raw.githubusercontent.com/cloudflare/partykit/main/packages/partyserver/README.md
- Hidden info holds because the client only ever receives its own view; the full
  state (both hands, deck order, pending secret duel choice, RNG seed) lives only in
  the DO memory/storage. Random draws and chaos die rolls are made on the server.
  Web Crypto `crypto.getRandomValues` exists in Workers: UNVERIFIED in saved sources
  (expected from https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).
- Requirement on our side: the rules engine must run in the Worker. game.js has no
  `document`/`window` references (grep count 0), which is promising; packaging it as
  a module the Worker can import is design work, not checked here.

Hibernation (keeps cost near zero, keeps sockets open):
- With the Hibernation API (`ctx.acceptWebSocket`), "Clients remain connected while
  the Durable Object is not in memory", duration charges do not accrue, and the
  object wakes automatically on a message; "In-memory state is reset" and the
  constructor runs again. Per-socket data survives via `serializeAttachment()` (max
  16,384 bytes; lost if either side closes). Larger state: Storage API.
  Source: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- Protocol pings get automatic pongs without waking the object; app-level
  auto-responses via `setWebSocketAutoResponse()` are not charged wall-clock.
  Sources: same page; https://developers.cloudflare.com/durable-objects/platform/pricing/
- Lifecycle: hibernates after 10 s with no request/event, only if no
  setTimeout/setInterval is pending, no unfinished waitUntil I/O, and the standard
  (non-hibernation) WebSocket API is not used; "the in-memory state is discarded".
  Non-hibernatable idle objects are evicted after 70-140 s.
  Source: https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/
- "Events such as alarms, incoming requests, and scheduled callbacks prevent
  hibernation. This includes setTimeout and setInterval usage."
  Source: https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- PartyServer: `static options = { hibernate: true }`; `onStart()` runs on first start
  and after waking, to reload state from storage. Do not override
  webSocketMessage/webSocketClose/alarm; use onMessage/onClose/onAlarm.
  Source: partyserver README (above).
- Design consequence: write game state to `ctx.storage` after every accepted action
  and reload it in onStart/constructor. Do not rely on in-memory variables.

Clocks:
- Server should store turn-start timestamps and compute remaining time on each
  message; for flag-fall without a message, use a DO alarm (`ctx.storage.setAlarm`),
  not setTimeout (setTimeout blocks hibernation). Each setAlarm is billed as one row
  written; alarm handlers have a 15 min wall-time limit.
  Sources: https://developers.cloudflare.com/durable-objects/platform/pricing/
  https://developers.cloudflare.com/durable-objects/platform/limits/
- Whether an alarm firing wakes a hibernated object: the lifecycle page lists alarms as
  events that start execution and says the constructor runs on any incoming event
  while hibernated; it does not say so in those words. Treat as likely, UNVERIFIED
  until tested with `wrangler dev`.

Reconnects:
- Server side: nothing built in for identity. A reconnect is a new socket with a new
  connection id. We must give each seat a secret token at create/join, have the client
  send it on reconnect (query param or first message), and re-bind the seat; then
  resend that seat's full private view. Store the seat in the attachment / connection
  state.
- Client side: `partysocket` "Reconnects when a connection drops", buffers messages
  while disconnected (maxEnqueuedMessages default Infinity), backoff via
  minReconnectionDelay (default 1000 + random 0-4000 ms), maxReconnectionDelay
  (10000), reconnectionDelayGrowFactor (1.3), maxRetries (Infinity).
  Source: https://raw.githubusercontent.com/cloudflare/partykit/main/packages/partysocket/README.md
  Note: buffering stale moves is risky for a turn game; set maxEnqueuedMessages to 0
  or tag each action with a state version so the server rejects stale ones.
- Runtime updates: old runtime processes give existing WebSocket connections up to
  20 minutes, then terminate them; "Crashes, resource pressure, and shutdowns can
  interrupt work earlier." So reconnect handling is mandatory, not optional.
  Source: https://developers.cloudflare.com/workers/platform/limits/

Room lifecycle:
- Objects are unlimited and created on first request by name (`idFromName` /
  `getByName`; PartyServer routes `/parties/:server/:name`). A short room code can map
  directly to the object name. Expiry: set an alarm at creation; in onAlarm, close
  sockets and call `deleteAll()` so storage stops counting.
  Sources: https://developers.cloudflare.com/durable-objects/platform/limits/ (FAQ),
  https://developers.cloudflare.com/durable-objects/platform/pricing/ (deleteAll,
  storage billed until removed), partyserver README.
- Join guard: `onBeforeConnect` in routePartykitRequest can reject a socket (return a
  Response, e.g. 403/404) before it reaches the room, e.g. room full or bad code.
  Source: partyserver README; migrate guide step 4.

## (c) Setup, and coexisting with a static site on Vercel

Setup steps (PartyServer path; raw DO is the same minus the library):
1. Add a `server/` folder with its own package.json; devDependency `wrangler`, deps
   `partyserver` (server) and `partysocket` (client, or use plain browser WebSocket).
   This would be the project's first npm manifest (repo has no package.json today).
2. Write `server/index.js`: `class Room extends Server` with hibernate: true,
   onConnect/onMessage/onClose/onAlarm; default export fetch handler calling
   `routePartykitRequest`.
3. `wrangler.jsonc`: durable_objects.bindings [{ name, class_name }] and
   migrations [{ tag: "v1", new_sqlite_classes: [...] }]. Wrangler does not create
   migrations for you; add an entry whenever a class is added/renamed/removed.
4. Local: `npx wrangler dev`. Deploy: `npx wrangler login` then `npx wrangler deploy`
   to `https://<name>.<subdomain>.workers.dev`.
   Source: https://docs.partykit.io/guides/migrate-to-partyserver/ ;
   partyserver README.
- Whether `wrangler dev` (local mode) runs without a Cloudflare login: UNVERIFIED.
  If it does, all of stage 2 except deploy can be built and tested (including two
  headless clients through tests/audit/cdp.cjs) with no account.

Coexisting with Vercel:
- Simplest: static site stays on Vercel; browser opens `wss://<name>.<sub>.workers.dev`
  (or a custom domain). The page and socket are on different origins; the server
  should check the `Origin` header on upgrade and reject unknown origins (general
  WebSocket practice; not in the saved sources).
- Vercel's own WebSockets (Vercel Functions) are a poor fit for an authoritative room:
  public beta since 22 June 2026; a connection closes at the function max duration
  (Hobby 300 s, Pro up to 800 s, 1,800 s beta); a reconnect "can reach any instance";
  in-memory state only reaches sockets on the same instance, so room state and
  pub/sub need an external store such as Redis.
  Sources: https://vercel.com/docs/functions/websockets
  https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections
  For Chaosmate that means a forced reconnect at least every 5 min on Hobby plus a
  second service (Redis) for state: more moving parts than one Durable Object.
- Alternative (no Vercel needed): Workers can also serve the static site
  (`assets` in wrangler.jsonc; static asset requests free and unlimited). Not what
  the user planned; mention only as a fallback.
  Source: https://developers.cloudflare.com/workers/platform/pricing/

## Verdict

Fit: good. One Durable Object per room is exactly the model the game needs: a single
authoritative, single-threaded owner of full state that sends each seat only its own
view, makes all random draws, keeps sockets open through hibernation, and costs $0 at
two-friends scale on the Workers Free plan.

PartyKit itself is not an option any more (hosted platform shut down 23 Oct 2026).
Use either raw Durable Objects with the Hibernation WebSocket API or the PartyServer
library on top. Recommendation: raw DO (fewer dependencies, two players do not need
broadcast/tag helpers) unless the design wants partysocket's client reconnect for free;
plain browser WebSocket plus our own backoff is about 30 lines.

Risks:
- Free-plan DO CPU limit unclear (10 ms vs 30 s); keep per-message work small, test.
- Free limits fail hard instead of billing; add per-connection rate limits.
- Rules engine must run server-side; extraction from game.js is the main build cost.
- In-memory state lost on hibernation; must persist every accepted action.
- Sockets drop on runtime updates (up to 20 min grace) and network blips; reconnect
  with a seat token and full view resend is required.
- Alarm wake-from-hibernation behavior UNVERIFIED; test locally.
- Cross-origin from Vercel: validate Origin; no cookies needed.
- First npm/build tooling in a currently dependency-free repo.

Accounts needed: one Cloudflare account (Workers Free) for deploy, owned by the user.
Possibly none for local dev (UNVERIFIED). No PartyKit account. Vercel account only
for the later static deploy (already planned).

Installs to ask about (and log in ~/.claude/installs.md if global): wrangler (could be
a project devDependency instead of global), partyserver/partysocket if chosen.
