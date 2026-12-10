# M2 online play: hosting comparison and recommendation

Cross-check of code-audit.md, websocket-hosts.md, managed.md and p2p.md (all in this folder).
Checked 2026-12-10 against the saved source copies and, where marked "live", the official page fetched
today. Estimates are marked ESTIMATE; anything not confirmed in a source is marked UNVERIFIED.

## 1. What the game needs (from code-audit.md, re-checked in the code)

- Owner-only: hand contents, newly drawn card ids. Nobody: deck order. Hidden until both picked: the
  attacker's duel choice. Public: chaos die roll, played cards, board, scores, clocks, hand and deck counts.
- `ending(s, M.hands[activeSeat()].filter(playable))` at app/core/session.js:214 needs the NEXT mover's
  hand, so whoever decides game end must hold both hands (p2p.md cites :212; the code says :214).
- One injectable RNG (`random`, session.js:25/79) makes both shuffles and every die roll. Whoever holds
  it can predict both decks. Each seat draws only from its own deck (session.js:210, game.js:94), so a
  shared-deck mental-poker shuffle is never needed.
- Conclusion shared by all four notes: either one trusted authority holds full state and the RNG, or the
  two clients run a commit-reveal protocol and detect cheating after the fact.

## 2. Comparison table

Sources are numbered; the list is in section 6.

| | A. Cloudflare Durable Objects (one object per room; raw API or PartyServer) | B. Supabase Realtime + Edge Function authority | C. Ably or Pusher + Vercel function authority | D. P2P WebRTC, PeerJS cloud signalling, commit-reveal | E. Vercel Functions WebSockets + Redis |
|---|---|---|---|---|---|
| Free-tier limits | DO on Workers Free (SQLite only): 100,000 req/day, 13,000 GB-s/day, 5 GB storage; over a limit, further ops fail, no bill [1]. Workers Free: 100,000 req/day, 10 ms CPU per request [2] | Realtime Free: 200 concurrent conns, 100 msg/s, 2M msg/month [8][9]; Edge Functions 500,000 invocations/month; project paused after 1 week of inactivity [10][11] | Ably Free: 6M msg/month, 500 conns, 500 MAU [16]. Pusher Sandbox: 200k msg/day, 100 conns [17] | PeerJS cloud: no limits, SLA or terms published, donation-funded [20]. Cloudflare STUN free and unlimited; TURN 1,000 GB free then $0.05/GB [21]. Metered free TURN: 20 GB [22] vs 500 MB [23] (conflict, unresolved) | Public beta since 22 Jun 2026; socket closes at function max duration: Hobby 300 s [5] |
| Hidden info stays hidden | Yes. Room object holds full state; server sends each socket only its seat's view [3][4] | Yes, but only with the Edge Function as authority plus per-seat private topics gated by RLS; Broadcast alone is a relay [12][13] | Yes only with our own server authority; both are relays and need server-signed auth [16][17] | Partly. Each client keeps its own secrets; `ending()` needs the opponent's hand, so the hand owner must self-declare and is checked only at an end-of-match audit (p2p.md) | Yes in principle; state must live in Redis, a second vendor [5] |
| Fair random draws and die | Server RNG; `crypto.getRandomValues` available in Workers [6 live] | Server RNG in the Edge Function (Deno; RNG API UNVERIFIED in saved sources) | Server RNG in the Vercel function | Commit-reveal per draw and per die roll; fair if one side is honest [24][25]; cheating detected after the match, not prevented | Server RNG |
| Reconnects | Must build: seat token, resend full view. Hibernation keeps sockets open while the object sleeps [3]; runtime updates drop sockets after up to 20 min [2] | Client auto-reconnect with backoff; missed broadcasts not replayed by default; snapshot on reconnect needed [14][15] | Ably resumes within a 2 min connection-state TTL [16]; Pusher UNVERIFIED | Tab reload loses peer connection; secrets survive only in sessionStorage; another device cannot resume (p2p.md) | Reconnect may reach any instance; forced reconnect at least every 300 s on Hobby [5] |
| Cost at our scale (2 friends, a few matches a week) | $0 (ESTIMATE: well under 1% of daily request cap; 60 min unhibernated match = 450 GB-s, 3.5% of daily cap) [1]. Paid fallback $5/month minimum [7 live] | $0 while active; $25/month Pro to avoid pausing [10] | $0 on free tiers, plus Vercel function | $0 without TURN; TURN negligible bandwidth (ESTIMATE) [21] | $0 on Hobby plus a Redis free tier (UNVERIFIED limits) |
| Setup steps | server/ folder, wrangler devDependency (first package.json in repo), wrangler.jsonc with DO binding and migration, `wrangler dev` locally, `wrangler deploy` [3][18] | Account, project, anon sign-in, disable public Realtime access, 3 tables with RLS, RLS on realtime.messages, Edge Function deploy, supabase-js in client [12][13] | Account, token endpoint on Vercel, authority function, state store | Add peerjs, STUN list, optional TURN credential function, commit-reveal layer, resume handshake, audit replay [19] | Vercel function, Redis from Marketplace, socket handling [5] |
| Accounts needed | One Cloudflare account, for deploy only. Local dev: DOs always run locally and `wrangler dev` needs no login unless remote bindings are used [26 live] | One Supabase account; players anonymous | Ably or Pusher account plus Vercel | None minimum; Cloudflare or Metered for TURN | Vercel plus Redis vendor |
| Fit with later Vercel deploy | Good: static site stays on Vercel, browser opens wss to workers.dev (cross-origin; check Origin). Fallback: Workers can serve the static site too [2] | Good: static client, Supabase is separate | Good, but two vendors | Good: fully static | Native to Vercel, but beta, 300 s cap, plus Redis |

Also seen, not recommended: hosted PartyKit is shut down (deploys off 16 Oct 2026, platform deleted
23 Oct 2026) [18]; Render Free spins down after 15 min idle, about 1 min cold start, loses local state
[27]; Fly.io Free plan gives $5 of usage a month [28] (always-on cost not researched).

## 3. Recommendation

Cloudflare Durable Objects, one SQLite-backed object per room, using the Hibernation WebSocket API
directly (raw DO; PartyServer is optional sugar on the same platform and bill).

Reasons:
1. It is the only option where a single, single-threaded room process is the authority with no extra
   database or function hop: full state, both hands, deck order, duel choices and the RNG never leave
   it, and each socket gets only its seat's view [3][4]. This is exactly what `ending()` needs.
2. $0 at our scale on Workers Free, with large margins; a fault fails hard rather than billing [1].
3. Free projects do not pause (contrast Supabase [10]); hibernation keeps sockets open at no duration
   cost [3].
4. Whole build and the two-headless-client test can run locally with `wrangler dev` and no account [26];
   the Cloudflare account is needed only at deploy.
5. Keeps the Vercel plan: the static site stays on Vercel; only the room socket goes to Cloudflare.

Runner-up: Supabase Realtime with an Edge Function as authority. Same hiding guarantee and players
need no accounts, but it needs schema, RLS in two places, anonymous auth and an HTTPS+DB round trip per
move, and a free project pauses after a week without database activity until the owner resumes it [10][11].
P2P (D) is third: no server cost, but cheating is detected only after the match, the `ending()` check
relies on self-declaration, and some NAT pairs cannot connect without TURN.

## 4. Contradictions resolved and corrections

- code-audit.md section 4 suggests the authority could load game.js with `new Function` as
  tests/engine.cjs does. Wrong for Workers: "eval()" and "new Function" are not allowed [29 live]. The
  server build must wrap game.js (frozen) in a generated ES module (e.g. a build step that appends an
  export list to a copy), not edit it. This applies to option A; the Deno case (B) is UNVERIFIED.
- Alarm wakes a hibernated object: alarms docs say "If the Durable Object wakes up after being inactive,
  the constructor is invoked before the alarm handler" and alarms are at-least-once with retries [30 live].
  Supports using `setAlarm` for flag-fall and room expiry; still confirm under `wrangler dev`.
- `wrangler dev` without login: resolved by docs [26]; not yet run on this machine.
- Workers Paid price: $5/month minimum per account [7 live] (websocket-hosts.md had it UNVERIFIED).
- session.js line for `ending()`: 214 (code-audit.md correct; p2p.md says 212).
- Storage per object on Free: limits table says 10 GB, FAQ says 1 GB [1b]. Irrelevant at our size.

## 5. Still unverified, and open questions for the user

Unverified (test early in stage 2):
- DO CPU limit on Free: limits page says 30 s per message, its FAQ says Workers limits apply (Free 10 ms)
  [1b][2]. Measure `legal()` plus `ending()` per move under `wrangler dev`; a heavy `ending()` scan is the
  risk.
- Whether the 20:1 incoming-message ratio applies to the Free daily cap [1]; irrelevant at our volume.
- Current share of WebRTC sessions needing TURN (only 2015-16 data, 22%) (p2p.md); matters only for D.
- Metered free TURN amount (20 GB vs 500 MB) [22][23]; matters only for D.

Decisions for the user:
1. Hosting: approve Cloudflare Durable Objects (recommended) or pick Supabase / P2P.
2. Accounts and installs: OK to add a project `server/package.json` with `wrangler` as a devDependency
   (no global install) now, and to create a Cloudflare account only when we deploy?
3. Static hosting: keep the site on Vercel with a cross-origin socket to workers.dev (recommended), or
   serve everything from Cloudflare?
4. Threat model: must hidden info be hidden from a friend using devtools (needs A or B), or is trusting
   the room creator acceptable (would allow simpler host-authoritative P2P)?
5. Clock policy online: does the clock start on handoff without a reveal click, and what timeout ends a
   stalled duel pick? (Today the curtain and duel are unclocked, code-audit.md section 3.)

## 6. Sources

- [1] https://developers.cloudflare.com/durable-objects/platform/pricing/ ; [1b] https://developers.cloudflare.com/durable-objects/platform/limits/
- [2] https://developers.cloudflare.com/workers/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/
- [3] https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- [4] https://developers.cloudflare.com/durable-objects/ (overview: one object coordinating multiple clients)
- [5] https://vercel.com/docs/functions/websockets and https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections
- [6] https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- [7] https://developers.cloudflare.com/workers/platform/pricing/ ("minimum charge of $5 USD per month")
- [8] https://supabase.com/docs/guides/realtime/limits
- [9] https://supabase.com/docs/guides/realtime/pricing
- [10] https://supabase.com/pricing
- [11] https://supabase.com/docs/guides/platform/free-project-pausing
- [12] https://supabase.com/docs/guides/realtime/authorization
- [13] https://supabase.com/docs/guides/realtime/broadcast
- [14] https://supabase.com/docs/guides/troubleshooting/realtime-heartbeat-messages
- [15] https://github.com/orgs/supabase/discussions/5641
- [16] https://ably.com/docs/platform/pricing/limits and https://ably.com/docs/auth
- [17] https://pusher.com/channels/pricing/ and https://pusher.com/docs/channels/server_api/authorizing-users/
- [18] https://docs.partykit.io/guides/migrate-to-partyserver/
- [19] https://peerjs.com/client/api/peer
- [20] https://peerjs.com/server/cloud
- [21] https://developers.cloudflare.com/realtime/turn/faq/ and https://developers.cloudflare.com/realtime/turn/
- [22] https://www.metered.ca/tools/openrelay/
- [23] https://www.metered.ca/stun-turn
- [24] https://en.wikipedia.org/wiki/Commitment_scheme
- [25] https://en.wikipedia.org/wiki/Mental_poker
- [26] https://developers.cloudflare.com/workers/development-testing/
- [27] https://render.com/docs/free
- [28] https://fly.io/docs/about/pricing/
- [29] https://developers.cloudflare.com/workers/runtime-apis/web-standards/
- [30] https://developers.cloudflare.com/durable-objects/api/alarms/
