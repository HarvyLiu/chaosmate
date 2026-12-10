# Managed realtime services for Chaosmate online play (M2 research notes)

Scope: Supabase Realtime in depth; Ably and Pusher briefly. Sources fetched 2026-12-10.
Anything not seen in a source is marked UNVERIFIED. Estimates are marked ESTIMATE.

Sources (S#):
- S1 Realtime limits: https://supabase.com/docs/guides/realtime/limits
- S2 Realtime pricing: https://supabase.com/docs/guides/realtime/pricing
- S3 Pricing page: https://supabase.com/pricing
- S4 Billing FAQ: https://supabase.com/docs/guides/platform/billing-faq
- S5 Project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- S6 Realtime Authorization: https://supabase.com/docs/guides/realtime/authorization
- S7 Broadcast: https://supabase.com/docs/guides/realtime/broadcast
- S8 Presence: https://supabase.com/docs/guides/realtime/presence
- S9 Edge Functions limits: https://supabase.com/docs/guides/functions/limits
- S10 Edge Functions overview: https://supabase.com/docs/guides/functions
- S11 Anonymous sign-ins: https://supabase.com/docs/guides/auth/auth-anonymous
- S12 API keys: https://supabase.com/docs/guides/api/api-keys
- S13 Heartbeats: https://supabase.com/docs/guides/troubleshooting/realtime-heartbeat-messages
- S14 Community, missed messages on reconnect: https://github.com/orgs/supabase/discussions/5641
- A1 Ably limits: https://ably.com/docs/platform/pricing/limits
- A2 Ably pricing: https://ably.com/pricing
- A3 Ably auth: https://ably.com/docs/auth
- P1 Pusher pricing: https://pusher.com/channels/pricing/
- P2 Pusher authorizing users: https://pusher.com/docs/channels/server_api/authorizing-users/

## (a) Supabase free-tier limits and cost

Realtime limits, Free plan (S1):
- Concurrent connections: 200 (Pro/Team 10,000).
- Messages per second: 100 (Pro 2,500). Channel joins per second: 100.
- Channels per connection: 100.
- Presence messages per second: 20; presence calls per client: 5 per 30 seconds; presence keys per object: 10.
- Broadcast payload size: 256 KB (Pro 3,000 KB).
- Broadcast replay retention 72 hours; 25 replay messages per request.
- Exceeding message rate: "Connections will be disconnected"; supabase-js reconnects when throughput drops (S1, tenant_events).

Realtime quota and billing (S2, S3):
- Free: 2 million messages/month, 200 peak connections. No over-usage billing on Free.
- Pro/Team: 5 million messages then $2.50 per 1 million; 500 peak connections then $10 per 1,000.
- Billing counts deliveries: a self-sent message "is billed as a received message", and a subscribed
  server connection "is billed as a recipient of every message on the channel" (S7). So a 2-player
  broadcast costs about 1 send + 1 receive.
- ESTIMATE: one match of a few hundred moves plus clock/presence traffic is on the order of
  thousands of messages, far below 2 million/month for two friends.

Plans (S3):
- Free: $0, "Free projects are paused after 1 week of inactivity", limit of 2 active projects,
  500 MB database, 5 GB egress, 50,000 MAU, Edge Functions 500,000 invocations/month.
- Pro: from $25/month (first project included, additional from $10/month), no pausing (S4:
  "all projects within the organization benefit from no project pausing").

Pausing (S5):
- Free projects with low activity over a 7-day period are paused. "Inactive" = not enough
  "user database activity over the past week"; "a few user requests to the database each day" is enough.
- Restore is manual: Dashboard -> project -> "Resume project"; restorable up to 1 year after pausing.
- Whether Realtime Broadcast traffic alone counts as activity: not stated (UNVERIFIED). If the design
  writes game state to Postgres (see b), play itself generates DB activity, but a week without games
  would still pause the project and break online play until the owner resumes it.
- Paused projects are not charged (S4).

## (b) Can hidden information stay hidden with no custom server?

What Broadcast is: a relay. Client sends over WebSocket, server forwards to other connected clients
on the topic (S7). There is no server-side game logic hook in Realtime itself.

Access control (S6):
- RLS policies on realtime.messages control who may join/read a topic (select) and who may send
  (insert), per extension (broadcast, presence). realtime.topic() and JWT claims are usable in
  policies. Private channels need `private: true` on the client and "Allow public access" disabled
  in Realtime Settings.
- Policies are evaluated on join and cached for the connection; "Your database is not queried for
  every Channel message." Revoked access persists until the JWT expires or is refreshed.
- "Increased RLS complexity can impact database performance and connection time."
- Postgres Changes on RLS tables only deliver rows the client may read (S6), so per-seat rows
  (e.g. a hand row owned by auth.uid()) can be streamed privately.

Identity without accounts (S11): signInAnonymously() creates an anonymous user with the
`authenticated` role and an is_anonymous claim, so RLS can key on the user. IP limit 30 anonymous
sign-ins per hour (configurable); docs recommend CAPTCHA/Turnstile against abuse; anonymous users
are not auto-deleted.

Consequence: RLS can give each seat a private topic (e.g. room:CODE:seat:white readable only by
that player's uid). But someone must WRITE each player's private view, deal from a shuffled deck
and roll the chaos die. With clients only, that dealer is one of the players (host-authoritative):
the host's browser holds the opponent's hand and deck order in memory and could cheat or peek.
Avoiding that client-only needs commitment / mental-poker schemes (complex; see other notes).

So a trusted authority is required, and on Supabase it is one of:
1. Edge Function as authority (recommended if Supabase is chosen). Client calls the function over
   HTTPS with its JWT; function loads room state from Postgres (secret key, server-side only),
   validates the move with the rules engine, applies RNG (shuffle, chaos die) server-side, saves
   state, then sends each seat its own view to its private topic via channel.httpSend()/REST
   (docs advise httpSend rather than subscribing from a server, S7). Limits (S9): 2 s CPU per
   worker, 256 MB memory, wall clock 150 s on Free, 150 s request idle timeout. Cold starts:
   "cold starts are possible" (S10); no latency or cold-start figures published (UNVERIFIED).
   Each move = HTTPS round trip + DB read/write + broadcast; for a turn-based game this is likely
   acceptable but adds latency on every move (ESTIMATE, not measured).
   Rules reuse: game.js is a plain classic script with globals and no `document.` references
   (grep count 0) and uses Math.random in shuffle()/draw(); it would need an export shim to load
   in the Deno runtime and an injectable RNG for shuffle (draw already takes a `random` param).
2. Postgres function (SECURITY DEFINER RPC) as authority, broadcasting with realtime.send()
   (S7). Keeps state in tables clients cannot read directly. Downside: rules would have to be
   re-written in PL/pgSQL, duplicating game.js. Not recommended.
3. Vercel Serverless Function as authority, with Supabase only as the relay/DB. Same shape as
   option 1 but splits the backend across two vendors.

Clock fairness: Broadcast gives no server timestamps; with an Edge Function authority, the
function can stamp server time on each move (design choice, not a Supabase feature).

## (c) Reconnect, presence and setup

Reconnect (S13): heartbeat every 25 s by default (heartbeatIntervalMs); on heartbeat timeout the
client "automatically attempts reconnection with exponential backoff (1s, 2s, 5s, 10s)". Whether
channels auto-rejoin is not stated (UNVERIFIED). Background tabs can drop silently; `worker: true`
moves heartbeats to a Web Worker (Supabase troubleshooting guide, per search; not opened in full).
Missed messages: docs do not say they are replayed; community reports they are lost (S14).
Mitigations: (i) Broadcast replay for private channels, but only for messages sent from the
database via realtime.send(), max 25 per request, 72 h retention (S7); (ii) simpler: on reconnect
the client asks the authority for a fresh snapshot of its seat view. Option (ii) fits better.

Presence (S8): join / leave / sync events, meant for slow-changing state such as online/offline;
good for "opponent connected / disconnected" UI. Free limit 20 presence messages/s (S1). Presence
cannot be trusted for game state.

Keys in a static client (S12): the publishable key (or legacy anon key) is "Safe to expose online";
RLS decides what it reaches. The secret (service_role) key "bypasses every Row Level Security
policy" and must never be in a browser, shipped app or source control; it belongs only in Edge
Function secrets.

Setup steps (Supabase + Edge Function authority):
1. Supabase account (email or GitHub) and a Free organization + project (asks user: account creation).
2. Enable anonymous sign-ins; consider Turnstile/CAPTCHA.
3. Realtime Settings: disable "Allow public access".
4. SQL: rooms / room_players / room_state tables with RLS; RLS policies on realtime.messages
   restricting seat topics to the seat's uid and room topics to members; deny client inserts on
   seat topics (only the server sends).
5. Write and deploy the Edge Function (Supabase CLI install, log in ~/.claude/installs.md, or the
   dashboard editor; dashboard bundling caps function size at 5 MB, S9).
6. Client: supabase-js from npm or an ESM CDN (UNVERIFIED which the project would use; the app has
   no bundler visible), publishable key and project URL in client config.
7. Keep-alive or accept pausing (Free) / upgrade to Pro $25/month.

## Ably and Pusher (brief)

Ably (A1, A2, A3): Free $0, up to 500 MAUs; 6,000,000 messages/month; 500 concurrent connections;
500 concurrent channels; 64 KiB max message; connection state TTL 2 minutes (dropped connections
can resume and recover messages within that window). Pro listed at $29/month (1K MAUs, billed
annually). Auth: "Never use API keys in client-side code"; clients need short-lived tokens issued
by your own server (e.g. a Vercel function). Still a relay: hidden info needs a server authority.

Pusher Channels (P1, P2): Sandbox free: 200k messages/day, 100 concurrent connections; Startup
$49/month. Private/presence channels require "an authorization token signed by your server", so
a server endpoint (e.g. Vercel function) is mandatory. Relay only; same authority problem.
Pausing on inactivity: not mentioned in the saved Ably/Pusher sources (UNVERIFIED either way).

## Verdict

Fit: workable but not a natural fit. Managed realtime services are relays; none can keep a hand,
deck order, duel choice or die roll hidden from both players without a separate trusted authority.
With Supabase that means anonymous auth + Postgres tables + RLS on realtime.messages + an Edge
Function that runs the rules and RNG and pushes per-seat views. Free limits (200 connections,
2M messages/month, 500k function invocations) are far above two-friend needs.

Risks:
- Free project pauses after about a week without DB activity; online play breaks until the owner
  manually resumes it (or pay $25/month Pro).
- Many moving parts (schema, RLS on two places, anon auth, function, per-seat topics); RLS mistakes
  leak hidden info silently.
- Per-move latency of HTTPS + DB + broadcast, plus possible Edge Function cold starts (no published
  figures).
- Missed broadcasts during a drop are not replayed by default; snapshot-on-reconnect required.
- game.js needs an export shim and injectable RNG to run server-side (needed for any authoritative
  backend, not Supabase-specific).

Accounts needed: one Supabase account (project owner). Players need no accounts (anonymous sign-in).
Ably or Pusher would need their own account plus a token/auth endpoint on Vercel, i.e. two vendors.

Compared with a websocket room host where the room process itself holds state and is the
authority (PartyKit / Durable Objects; see the other notes), Supabase adds a database and a
stateless function per move to get the same guarantee. Recommend it only if those hosts are ruled out.
