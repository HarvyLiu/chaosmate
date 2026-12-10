# Online research: peer-to-peer WebRTC with a small signalling step

Researched 2026-12-10 for M2 (room codes). Scope: two friends, browser only, static site later on Vercel.
Sources were read from saved copies (scratchpad INDEX) or fetched live; each claim cites its URL.
Anything not seen in a source is marked UNVERIFIED. Code facts cite app/core/session.js and game.js.
The code audit (docs/research/online/code-audit.md) did not exist when these notes were written; the
hidden-information list below comes from a direct read of session.js and game.js.

## Hidden information in the code today (for question b)

- Decks: each seat has its own deck, `M.decks[seat] = shuffled(CM.decks.get(seat))` (session.js:85),
  Fisher-Yates with an injectable `random` (session.js:45-50). Draws pop from the mover's own deck after
  each committed move: `draw(s, M.decks[seat], M.hands[seat], random)` (session.js:210, game.js:94).
  Nothing is ever drawn from the opponent's deck. This matters: no shared deck means no mental-poker shuffle.
- Hands: `M.hands[seat]`; a played card leaves the hand when the move commits (session.js:208).
- Chaos die: rolled inside `draw()` only when the drawn card is type 5 and hands are not yet awake;
  `1 + floor(random()*6)`, a 6 awakens both hands (game.js:94). The result is public once rolled.
- Duel (Trial by Combat): attacker chooses Strike/Guard/Feint first ('sealed' stage), then the defender
  chooses; then both are compared (session.js:170-194). The attacker's choice must stay hidden from the
  defender until the defender has chosen.
- Ending check reads the active seat's hand: `ending(s, M.hands[activeSeat()].filter(playable))`
  (session.js:212). The opponent's client cannot evaluate this alone if hands are hidden; the hand owner
  must declare it (verifiable later). Flag for the design doc.

## (a) Connection success without TURN; free STUN/TURN

Findings
- WebRTC always needs a signalling channel to swap offer/answer (SDP) and ICE candidates; WebRTC does not
  provide it. https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity
- Candidate types: host (the peer's actual IP), srflx (from STUN), relay (from TURN). Note the privacy
  consequence: without a forced relay, each friend learns the other's IP addresses. Same MDN page.
- Without TURN some pairs cannot connect at all. PeerJS FAQ: "A small percentage of users are behind
  symmetric NATs" and when two such users meet "NAT traversal is impossible". https://peerjs.com/client/faq
- Only measured rate found is old: callstats.io data Jan 2015-Feb 2016, "22% of the conferences need some
  kind of TURN relay server" (sample: their 100+ customers, mostly conferencing).
  https://webrtchacks.com/usage-stats/  No current (2024-2026) public figure found: UNVERIFIED for today.
  Mobile carrier networks (CGNAT) are a common relay case: UNVERIFIED, no source read.
- PeerJS default ICE config is STUN only: `{ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }`,
  no TURN. https://peerjs.com/client/api/peer
- Google STUN (stun.l.google.com:19302): no published limits or terms found. UNVERIFIED.
- Cloudflare STUN `stun.cloudflare.com:3478/udp` is "free and unlimited".
  https://developers.cloudflare.com/realtime/turn/faq/
- Cloudflare TURN: $0.05 per GB egress to the client, "free tier of 1,000 GB before any charges start";
  ports 3478 udp/tcp, 443 udp, 80 tcp, TLS 5349/443. https://developers.cloudflare.com/realtime/turn/ and
  the FAQ above. Credentials must be minted server-side: POST
  `https://rtc.live.cloudflare.com/v1/turn/keys/$TURN_KEY_ID/credentials/generate-ice-servers` with the key
  secret as Bearer token, body `{"ttl": 86400}`; "Clients never receive the TURN key". Needs a Cloudflare
  account. https://developers.cloudflare.com/realtime/turn/generate-credentials/  Max credential TTL 48 h
  (FAQ). On Vercel this would be one small serverless function holding the secret.
- Metered Open Relay: page says "20 GB of free TURN Usage every month", ports 80/443, TURNS, needs a free
  account and API key fetched from `https://<app>.metered.live/api/v1/turn/credentials?apiKey=...`.
  https://www.metered.ca/tools/openrelay/  CONFLICT: Metered pricing page lists the free tier as
  "500 MB monthly TURN usage (ingress + egress)" plus Realtime Messaging "100 connections, 100k
  messages/mo", hard-capped. https://www.metered.ca/stun-turn  Treat the free TURN amount as unresolved.
  Note the Open Relay pattern puts the API key in client code (per the page's own example).
- Data channel traffic through TURN stays encrypted (DTLS); the relay cannot read it.
  https://developers.cloudflare.com/realtime/turn/faq/ and https://www.metered.ca/tools/openrelay/
- Volume: a Chaosmate match is a few hundred small JSON messages, so TURN bandwidth cost is negligible
  on any of the above (estimate, not measured).

## (b) Hidden information between two untrusted peers

Options
1. Host-authoritative P2P. The room creator runs session.js for both seats and sends the guest a filtered
   view. Simplest port (session.js nearly unchanged). But the host's browser holds both decks, both hands,
   the duel choice and the RNG; devtools shows them, and the host can pick die rolls. Fails the "stay
   hidden and fair" requirement against a curious host. Fine only if the friends accept trusting the host.
2. Full mental poker (commutative-encryption shuffle, SRA style). Designed for a shared deck with no
   trusted party; the scheme must resist known-plaintext attacks, and the standard protocol is described as
   too slow for real-time poker. https://en.wikipedia.org/wiki/Mental_poker  Not needed here because each
   player draws only from their own deck. WebCrypto has no commutative cipher, so this would mean a BigInt
   implementation (assessment, not sourced). Reject.
3. Lockstep plus commit-reveal (recommended P2P shape). Both clients run the deterministic public engine on
   public moves; each client keeps only its own secrets; commitments make secrets binding and hiding.
   Commitment properties and coin flipping by commitment: https://en.wikipedia.org/wiki/Commitment_scheme
   The "any one honest contributor makes the sum uniform" argument for combining random values:
   https://en.wikipedia.org/wiki/Mental_poker (non-shuffling protocol section).
   Hash commitments can use `crypto.subtle.digest('SHA-256', ...)`, which is secure-context only (HTTPS or
   localhost). https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest  A LAN IP over plain
   http is NOT a secure context. https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts
   So LAN playtests must use https or localhost.

Practical scheme for this game's four secrets (my design sketch, to be checked by the design author):
- Own deck and draws (hidden from the opponent, and unpredictable and unstackable by the owner):
  at match start each player picks secret per-draw values c_1..c_n and salts, and sends
  H(c_i || salt_i) for every i (or one hash over the list plus per-item openings). The deck stays in a
  fixed public-to-self canonical order (e.g. sorted card ids). At draw i the opponent sends a fresh random
  r_i in the clear; the owner takes the card at index (c_i + r_i) mod remaining. The owner cannot predict
  r_i, so cannot stack; the opponent does not know c_i, so learns nothing. One message from the opponent
  per draw; it can be sent automatically when the opponent receives the move, so no extra wait in practice.
- Chaos die (public, fair): the same draw message carries a second opponent value e_i; the owner also
  committed d_i at start. Roll = 1 + ((d_i + e_i) mod 6) using rejection sampling or 32-bit values
  (modulo bias about 1e-9, acceptable). The owner reveals d_i with its salt at once (the roll is public),
  and the opponent verifies.
- Played cards: the owner announces the card id; the opponent checks legality on the public board.
  Hand size is public.
- End-of-match audit: each player reveals all c_i, d_i, salts and their deck list; the other client
  replays every draw and every played card and flags a mismatch. This detects cheating after the fact;
  it does not prevent it. It also reveals the deck list at the end (decide whether that is acceptable).
- Duel choice: attacker sends H(choice || nonce); defender sends its choice in plain; attacker reveals
  choice and nonce; defender verifies. An attacker who refuses to reveal (to dodge a loss) must be ruled:
  timeout counts as a forfeit of that duel or the match.
- Ending check that reads the hand (session.js:212): the hand owner declares "no playable card" and the
  audit verifies it.
- Clocks: neither peer is trusted; each client can measure the opponent's think time from its own receipt
  times (send-to-receive includes latency). Out of scope here; see the design doc.

Residual risks of option 3: a modified client can still see its own secrets early (normal), stall, abort,
or lie and be caught only at the audit; code complexity is a new protocol layer on top of session.js; the
whole match state must be replayable from the message log for the audit.

## (c) Reconnects and setup

Findings
- PeerJS: `peer.disconnect()` drops the signalling server link but leaves data connections intact; the ID
  "will be forfeited on the (cloud) server"; `peer.reconnect()` retries the old ID and works only for a
  disconnected, not destroyed, peer; `destroy()` closes all connections. Errors: 'unavailable-id' (ID
  taken; not fatal if open P2P connections exist), 'peer-unavailable', 'network', 'server-error'; "Errors
  on the peer are almost always fatal". https://peerjs.com/client/api/peer
- PeerServer "may hold a connection offer for up to 5 seconds" to help rapid reconnects between pages.
  https://peerjs.com/client/faq
- Self-hosted PeerServer drops a client after `alive_timeout` 60000 ms default with no traffic; message
  `expire_timeout` 5000 ms; `concurrent_limit` 5000. https://github.com/peers/peerjs-server
  The cloud server's values are not published: UNVERIFIED.
- Tab reload: the page's RTCPeerConnection and all JS state are gone; the peer must signal again and the
  game must resume from saved state. Network switch: ICE restart (`restartIce()`) fires
  `negotiationneeded` and needs a new offer over the signalling channel, so the signalling link must be up.
  https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/restartIce
  Whether PeerJS DataConnection supports ICE restart: UNVERIFIED (not in the pages read). Metered claims
  its own SDK does "WebSocket reconnect + ICE-restart" (vendor claim): https://www.metered.ca/tools/openrelay/
  Simplest robust plan: on any drop, open a fresh data connection and run a resume handshake
  (match id, last sequence number seen, replay missing messages).
- Hidden-state consequence for P2P: a player's secrets (hand, c_i, d_i, salts, duel nonce) exist only in
  their own browser. A reload survives only if they are saved in sessionStorage (same tab survives reload);
  a lost tab or a different device cannot resume, because the opponent never held those secrets.
  In host-authoritative P2P a guest reload is easy (host resends the view) but a host reload loses the
  match unless the host persisted it.
- Room codes on PeerJS cloud: the cloud is shared and "IDs may collide if you set them manually"; "For
  high-traffic applications, please host your own PeerServer"; no limits, SLA or terms published; funded
  by donations. https://peerjs.com/server/cloud  The cloud runs on port 443, which some networks block.
  https://peerjs.com/client/faq  Use a namespaced ID such as `chaosmate-<code>` for the host only; give the
  guest a random ID; on 'unavailable-id' pick a new code.
- Self-hosting signalling on Vercel: Vercel Functions now accept WebSockets on all plans (Fluid compute),
  but connections close at the function's max duration and reconnects may land on another instance, so
  rooms must live in an external store such as Redis. https://vercel.com/docs/functions/websockets
  PeerServer keeps its peer registry in memory (assessment from its README, which shows only in-process
  options), so running it unchanged on Vercel is a poor fit: UNVERIFIED in practice. A long-running host
  (Docker `peerjs/peerjs-server`, or any small VM) works per the README.
- Metered Realtime Messaging is a managed signalling alternative (pub/sub over one WebSocket, presence,
  JWT credentials minted by "your backend"); free tier 100 concurrent connections and 100k messages a
  month, hard-capped. https://www.metered.ca/tools/openrelay/ and https://www.metered.ca/stun-turn

Setup steps (PeerJS cloud path, no accounts)
1. Add `peerjs` (npm or a vendored ESM build) to the static app. https://peerjs.com/docs/
2. Host: `new Peer('chaosmate-' + code)`; guest: `new Peer()` then `peer.connect('chaosmate-' + code)`.
3. Pass an `iceServers` list: Cloudflare or Google STUN; optional TURN (see a).
4. Build the resume handshake, sessionStorage persistence and the commit-reveal layer.
5. Tests: two headless Chrome clients on one machine connect via host candidates (no NAT exercised);
   for repeatable tests run a local PeerServer (`npm install peer`, dev dependency) instead of the cloud.
   NAT and TURN paths need a manual two-network test (phone hotspot plus home Wi-Fi).

## Verdict

Fit: workable but the weakest of the three families for this game. P2P removes the server cost, yet
"hidden and fair" between untrusted peers needs the lockstep plus commit-reveal layer above (the game's
per-seat decks make that feasible without mental poker), and cheating is detected only at the end-of-match
audit. Host-authoritative P2P is much simpler but the host sees everything.

Risks
- Roughly one in five sessions needed TURN in 2015-16 data; current rate unknown. Without TURN some pairs
  never connect; adding TURN needs an account and, for Cloudflare, a server-side credential function.
- PeerJS cloud: shared, donation-funded, no SLA or published limits, port 443 may be blocked, IDs may
  collide. A self-hosted PeerServer needs a long-running host, which Vercel functions are not.
- Reconnect after reload works only with careful sessionStorage persistence; device switch cannot resume.
- Each peer sees the other's IP address unless traffic is forced through TURN.
- New protocol code (commitments, audit, resume) is the largest part of the work and the riskiest to test.

Accounts needed
- None for the minimum (PeerJS cloud + public STUN).
- Cloudflare account (TURN, plus a Vercel function for credentials) or Metered account (Open Relay TURN
  and/or Realtime Messaging) for reliable connection rates. Ask the user before creating any of them.
