# Chaosmate M2 - online room codes: design

Amended during stage 2 (2026-12-10): update.seat, upgrade budget and token subprotocol.

Status: approved by the user 2026-12-10 (questions resolved, see section 10). Two friends on two devices play one match through a 4-letter room code.
Inputs: research `docs/research/online/comparison.md` (hosting choice, sources [1]-[30]),
`code-audit.md` (hidden info, RNG, phases, seams; cited as "audit section N"),
`websocket-hosts.md` (DO and hibernation details). UI look and screen structure: `docs/design/ui-v3.md`.
Line numbers are at commit 8623fbd.

Fixed by the user: Cloudflare Durable Objects (one SQLite-backed object per room, Hibernation WebSocket
API), server in `server/` with `wrangler` as a devDependency, local dev and tests through `wrangler dev`
with no account, deploy later (ask first); static site stays on Vercel and opens a cross-origin `wss` to
workers.dev; server-kept clocks; 4-letter codes; Pass & Play unchanged; `game.js` frozen.

## 0. Summary of decisions

| # | Decision | Reason |
|---|---|---|
| D1 | One `Room` DO per code is the only authority: full state, both hands, deck order, duel picks, RNG | `ending()` needs both hands; one RNG predicts both decks (audit sections 1-2) |
| D2 | Server rules live in `server/src/match.js`, a pure JSON-state reducer over the generated engine module; a parity test runs it against `app/core/session.js` on the same seeded games | session.js holds hidden private state (`last`, `random`) and UI phases; a pure reducer survives hibernation by reload; parity test stops drift |
| D3 | The client keeps `session.js`; it gains an online mode behind one `link` variable that is null in Pass & Play | Screens already read `CM.match` and the bus; no second controller for them to learn |
| D4 | Server sends each seat a full redacted view plus an ordered event list after every change | No incremental client state to drift; reconnect is the same message |
| D5 | Codes: 4 letters, alphabet without I and O, no digits (section 3.2 answers "is 4 enough") | Enough for 2-friend scale given per-IP (/64 for IPv6) and global failed-join limits and a code that closes once Black joins; letters are easier to say and type |
| D6 | Duel picks stay sequential (attacker first), each on the picker's clock | Same rules as Pass & Play; only one clock ever runs |
| D7 | Next clock starts at server commit time + the table's settle allowance (260 ms, 480 ms with a card) | "Clock starts when the move settles" without trusting a client animation |
| D8 | Disconnect grace 120 s in a live match, then loss by abandonment; clocks keep running meanwhile | Phone lock or app switch survives; no unclocked stall |
| D9 | Joiner adopts the room's settings into `CM.settings`, then sends the deck saved for its seat | Reuses `CM.decks` and the collection unchanged |
| D10 | Creator is White in match 1; colours swap on each rematch | Simple, fair over a session; decks re-sent for the new seat |

## 1. Network model

```
 device A (White)                     Cloudflare (workers.dev)                    device B (Black)
 index.html (Vercel)                  Worker fetch: routing, Origin, limits        index.html
  CM.session (online mode)            |-- Gate DO (per client IP): rate limits
  CM.online (socket, token) <--wss--> |-- Room DO "KXRT": state in SQLite  <--wss--> CM.online
                                          match.js + engine.gen.js + RNG
```

- **Authority.** The Room DO validates every intent with the frozen engine (`legal`, `contested`,
  `resolveMove`, `draw`, `ending`), applies it, persists the whole room as one JSON value
  (`ctx.storage.put('room', ...)`, a few KB) before replying, and reloads it in the constructor after
  hibernation ([3]; websocket-hosts.md section b). No module-level mutable state: several objects may
  share an isolate (UNVERIFIED for DOs; cheap to respect).
- **Engine in Workers.** `eval`/`new Function` are not allowed [29]. `server/scripts/gen-engine.mjs`
  writes `server/src/gen/engine.js` = `game.js` text verbatim + `export {ranks, cards, formats, side,
  enemy, start, legal, resolveMove, controller, contested, ending, draw};` and a `makeDecks(settings)`
  factory that wraps `app/core/decks.js` verbatim with a stub `CM = {settings, bus: {emit() {}}}` and a
  null `localStorage`. Generated on `npm run gen` (run by `dev`, `test`, `deploy`), gitignored. A unit test
  asserts the embedded text equals the current `game.js`/`decks.js`.
- **Per-seat views.** `view(room, seat)` is the only way state leaves the object:

| Field | Sent to | Notes |
|---|---|---|
| `s` (engine state incl. `mode`, `awake`, `loanMask`, `swapped`, `lastMove`) | both | public (audit section 1) |
| `hand` (ids) | owner only | opponent gets `handCount` |
| deck | nobody | `deckCount` per seat only |
| `fresh` | owner only | |
| `clocks`, `running` (seat or null), `scores`, `result`, `lastMove`, `format`, `preset`, `worlds`, `phase` | both | `phase` is `play`, `duel` or `over` on the server |
| `fight` | both, without `choices` | plus `sealed: true` once the first pick is in |

- **Event redaction.** Events mirror session.js names and payloads (ui-v3.md section 3) so screens need
  no new handlers: `move`, `world`, `duel`, `over` go to both unchanged; `draw` goes to the owner as is
  and to the other seat with `id: null` (`roll`, `text`, `awakened` stay public, as in the curtain
  today). Never sent: `arm`, `select`, `promote` (local UI, `arm` carries a hand id), `reveal.newest`
  (built locally from the owner's own view), `fight.choices`, deck order.
- **Game end.** The server calls `ending(s, hands[next].filter(playable))` exactly as session.js:214; the
  client never decides a result.
- **RNG.** `random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32` [6]. Consumed in the
  session.js order (White shuffle, Black shuffle, then one value per dormant Chaos draw) so the parity
  test can feed both sides the same seeded stream. Tests inject a seeded function; production has no seed.
- **Settings and decks.** Creator sends `{format, preset, worlds}` at create; the server checks
  `format` in `formats`, `preset` in the three presets, `worlds` a duplicate-free subset of rank-5 ids
  (same normalising as settings.js:15). Each seat sends its deck in `ready`; the server accepts it only if
  `deck.length === size()` and `valid(deck)` under `makeDecks(room.settings)`, never its own defaults
  (audit section 1, decks.js:41-49).
  The host can share the room code with an unfinished deck. Both seats can edit their drafts in the
  lobby until they press Ready. The match begins once both connected seats have submitted valid decks.

## 2. Message protocol (version 1)

Transport: HTTPS for create/join, then one WebSocket per seat. JSON text frames, max 4 KB (larger: close
1009). Every server message carries `t`; game-bearing ones carry `v`, the game version, +1 only on start,
an accepted move, a duel pick or a result. Lobby changes (connect, drop, ready, grace) never change `v`, so
an opponent's blip cannot make an intent in flight `stale`. Clients ignore unknown fields; the server
answers unknown `t` with `error bad_request`.
Protocol version `p=1` travels in every HTTP body and the socket URL; a mismatch gets `426` / close 4001
with `error protocol` and the client shows "This page is out of date - reload". Additive fields do not
bump `p`; renames or removals do.

HTTP (Worker; JSON in and out; Origin checked):

| Request | Body | Success | Errors |
|---|---|---|---|
| `POST /api/rooms` | `{p, settings}` | `201 {code, seat: 'White', token}` | 400 bad_settings, 429 rate_limited, 503 no_code (8 collisions) |
| `POST /api/rooms/:code/join` | `{p}` | `200 {code, seat, token, settings}` | 400 bad_code, 404 not_found (unknown, expired or full: a full room does not confirm its code exists), 429 rate_limited |
| `GET /api/rooms/:code/ws?p=1` (Upgrade) | none; subprotocols `['cm1', 'tok.<token>']` | 101 answering subprotocol `cm1` | 400, 426, 429 (upgrades count in the Gate; past the global failed-join budget only an upgrade whose `tok.` subprotocol matches a seat of a live room gets through, section 3.3). A wrong `p` and an unknown or closed code get a socket that closes 4001 / 4004; an upgrade to an unknown code counts as a failed join |

Tokens never go in URLs (they get logged). The client offers the seat token as a second WebSocket
subprotocol, `new WebSocket(url, ['cm1', 'tok.' + token])`, and the server always answers `cm1` (a browser
fails a handshake that offered protocols and got none back); the server reads that copy only for the
budget exception in section 3.3, never logs it and never echoes it. `hello` stays the authentication:
the first socket message must be `hello` within 10 s or the
socket is closed 4003. The deadline is one of the times in the room's single alarm (section 5), not a
`setTimeout`, which would block hibernation (websocket-hosts.md:110-111).

**Validation** (`server/src/protocol.js`, strict schema, before any engine call): `from`, `to`, `pick` and
`v` must pass `Number.isInteger` and be in range (squares 0-63, pick 0-2); `card` is null or a string that
is an own key of `cards`; `promo` is null or one of `q r b n`; `deck` is an array of such strings; unknown
fields are dropped. A string `from` would otherwise pass `legal()` and corrupt `resolveMove` arithmetic
or keep castling rights (`i===pos` never matches). **Per socket**: a token bucket of 30 frames per 10 s;
over it the socket is closed 4008 (each frame counts against the daily request cap).

Client to server:

| t | Fields | When | Server checks |
|---|---|---|---|
| `hello` | `token` | first frame of every socket | SHA-256(token) matches a seat; an older socket of that seat is closed 4000 `replaced` |
| `ready` | `deck: [ids]` | lobby, and after `over` (= rematch request) | phase, deck validity under room settings |
| `move` | `v, from, to, card (id or null), promo ('q','r','b','n' or null)` | own turn, phase `play` | `v` current, seat is `controller(s, s.turn)`, card in hand and `playable`, `to` in `legal(s, from, card)`, promo only for a pawn reaching the last rank |
| `duel` | `v, pick (0, 1, 2)` | phase `duel`, seat is `fight.chooser` | as session.js:171 |
| `offerDraw` | `v` | phase `play`, either authenticated seat | `v` current and no pending offer |
| `respondDraw` | `id` (positive safe integer), `accept` (boolean) | phase `play`, responding seat | offer ID matches and the authenticated seat is the other player |
| `resign` | none | phase `play` or `duel`, either seat | none (D: resign by either player) |
| `leave` | none | any time | in a live match = resign; in lobby frees the seat; creator leaving the lobby closes the room |
| `ping` (plain text) | none | every 20 s | answered `pong` by `setWebSocketAutoResponse`, does not wake the object [3]; the liveness check (section 4) reads the last auto-response time |
| `debug` | `seed`, `clocks`, `shift` (ms to backdate stored times) | only when `TEST_HOOKS=1` is passed by `--var` on the command line and the upgrade came from a loopback address | rejected otherwise; a unit test fails if `server/wrangler.jsonc` mentions `TEST_HOOKS` |

Server to client:

| t | Fields | When |
|---|---|---|
| `welcome` | `p, code, seat, v, lobby, view (or null), now, startsIn` | after a good `hello`; this is also the full snapshot on every reconnect |
| `lobby` | `lobby` | a seat joins, connects, drops, readies, or a grace deadline changes |
| `update` | `v, seat, events: [{name, detail}], view, now, startsIn` | after every accepted game change, per seat, redacted; `seat` is the recipient's seat (it changes on a rematch start, D10) |
| `error` | `code, message, v` | rejected intent; every rejected intent is followed by a fresh `welcome`, and the client unlocks input on any `error` |
| `closed` | `reason` (`expired`, `abandoned`, `left` to the seat that left, `friend_left` to the other seat) | before the server closes sockets and deletes the room |

`lobby = {state: 'waiting'|'ready'|'playing'|'over', seats: {White: {taken, connected, ready, graceUntil}, Black: {...}}, expiresAt, rematch: {White, Black}}`.
`expiresAt` is set in `waiting`/`ready` (last lobby change + 15 min) and `over` (+15 min), and is
`null` while `playing`; the 4 h hard cap is checked only outside `playing`.
`update.events` for a quiet move is `[move, draw]`; with a Chaos card `[move, world, draw]`; a duel round
`[duel]`, its end `[duel(done), move, draw]`; time, resignation or abandonment `[over]`.
`view.drawOffer` carries `{from, id}` or `null` so both seats can recover an offer on reconnect. An offer
or a decline sends `[draw-offer]` without changing the board version. A committed move by the responding seat
expires the offer. Acceptance sends `[over]` and increments `v`. A stale or inapplicable draw intent has no effect.
Error codes: `bad_request, protocol, bad_settings, bad_code, not_found, rate_limited, bad_token,
not_your_turn, illegal, stale, bad_deck, server`.
Close codes: 4000 replaced, 4001 protocol, 4003 bad or missing hello, 4004 room gone, 4008 rate limited.

## 3. Room lifecycle

### 3.1 Flow
1. **Create.** Worker draws a code (3.2), calls the Room DO `claim` with settings; the DO answers `taken`
   if it holds a live room, and the Worker retries up to 8 times. The DO stores settings, White's token
   hash, `expiresAt = now + 15 min`, and sets its alarm.
2. **Join.** Allowed only while Black's seat is free and the room is not expired; once taken, the code
   admits nobody. Issues Black's token. If no `hello` with it arrives within 30 s, the seat is freed and
   the token voided (a crashed page or a lucky guesser cannot hold it). The joiner sees the settings, its
   deck slot (Edit goes to the collection) and **Ready**.
3. **Start.** When both seats are connected and ready the server shuffles, sets clocks, phase `play`,
   `expiresAt = null`, and sends `update [start]`. Standard's opening budget starts after 260 ms.
   In Classic, both clocks wait until White commits the opening move.
4. **Over.** Result by mate, stalemate, objective, time, resignation, abandonment, repetition, or agreement.
   `expiresAt = now + 15 min`.
5. **Rematch.** `ready` from both seats after `over`: colours swap (D10), each client re-sends the deck
   saved for its new seat, new match in the same room and code.
6. **Expiry.** Lobby idle 15 min (from create or the last lobby change), 15 min after `over` without a
   rematch, or a hard cap of 4 h reached outside `playing`: send `closed`, close sockets, `ctx.storage.deleteAll()` so storage stops
   counting [1]. The code becomes free again.

### 3.2 Code format: is 4 letters enough? Letters plus digits?
Alphabet: A-Z without I and O (24 letters). Shown uppercase in the display serif; entry is
case-insensitive, spaces and dashes are stripped, any other character gets "Codes use the letters A to Z
except I and O". Generated with `crypto.getRandomValues` and rejection sampling (bytes >= 240 are redrawn)
so every letter is equally likely. A short blocklist (`server/src/blocklist.js`) rejects rude words.

Odds that guessing finds one open room during its 15 min window (limits in 3.3). A guess is a join
or a socket upgrade to the code; both count as failed joins when the code is unknown, so the global
budget covers both:

| Option | Codes | One IP (IPv6: one /64), capped at 60 joins/h | All attackers, global budget 30 failed joins / 10 min | No global budget, half the Free daily cap [1] (each guess is a Gate and a Room request) |
|---|---|---|---|---|
| **4 letters (24)** | 331,776 | 1 in 5,500 | 1 in 7,400 | about 15% |
| 4 of letters + digits 2-9 (32) | 1,048,576 | 1 in 17,000 | 1 in 23,000 | about 5% |
| 5 letters (24) | 7,962,624 | 1 in 133,000 | 1 in 177,000 | about 0.6% |

Collision on create is never a problem: with 10 live rooms a draw collides 1 time in 33,000 and the
server retries.

Recommendation: **keep 4 letters, no digits, with the global budget.** Per-IP limits alone are not
enough (many IPv4 addresses, and the last column), so the global failed-join budget is what makes 4
letters safe; without it, use 5 letters. The code is only a door to one open seat for at most ~15
minutes; once Black's seat is taken it admits nobody, a seat with no `hello` in 30 s is freed, and the
match is protected by the seat tokens. A lucky stranger costs one new code, not a leaked hand. Digits
buy only 3x more codes and bring look-alikes (0/O, 1/I/L, 5/S, 2/Z, 8/B), a keyboard switch on phones and
harder read-aloud. If guessing ever shows up, go to **5 letters**, not digits: the length is one server
constant, and the client accepts 4 to 6 letters from day one so the change needs no client release.

### 3.3 Rate limits
One singleton `Gate` DO (enough at this scale; one request per check). Per-IP keys are HMAC-SHA-256 of
`CF-Connecting-IP` with a secret `GATE_KEY` (wrangler secret; `.dev.vars` locally), IPv6 cut to its /64
first, so no raw or brute-forceable IP is stored. Sliding windows in memory with a storage copy: per IP,
join 10 per minute and 60 per hour, create 10 per hour, socket upgrades 30 per minute; globally, 30
failed joins per 10 minutes, after which every join and every socket upgrade gets 429 until the window
clears. A failed join is a join answered 404 or an upgrade to an unknown or closed code (the upgrade
would otherwise answer "is this code live" past the budget). That last rule can lock a real friend out
of joining for up to 10 minutes during an attack; accepted. It must not end live matches, so one
exception: past the budget an upgrade that offers subprotocol `tok.<token>` (section 2) still counts in
its per-IP window, then the Worker asks the Room whether SHA-256(token) is a seat of a live room; only
then is it let through (and still says `hello`). An unknown code and a live code without a valid token
both get the same 429, so there is still no oracle for live codes. Over any limit: 429 with
`retryAfter`, and the Room DO is not called (except the seat check of the exception above). Chosen over the Workers rate-limiting binding because its Free-plan and `wrangler dev`
support is UNVERIFIED; revisit if verified. Whether `wrangler dev` sets `CF-Connecting-IP` is
UNVERIFIED; fall back to one shared key locally.

### 3.4 Origin
The upgrade and both POSTs check `Origin` against `ALLOWED_ORIGINS` (wrangler var: the Vercel origin(s)
plus `http://localhost:*` and `http://127.0.0.1:*`). `Origin: null` (pages opened from `file://`, which
the audits use) is allowed only when `ALLOW_FILE_ORIGIN=1` (dev). This stops other web pages from using
the server; it does not stop scripts, which is why the server validates everything.

## 4. Reconnects and leaving mid-match

- **Seat token.** 128 random bits, base64url, returned once by create/join; the server keeps only its
  SHA-256. The client stores `localStorage['cm.online'] = {server, code, seat, token, at}` and clears it
  when the room closes. The seat is also kept in the socket attachment (`serializeAttachment`, under
  16 KB [3]) so a woken object knows which socket is which.
- **Reconnect.** Client detects loss by socket close or no `pong` within 10 s, then retries at 0.5, 1, 2,
  4, 8, 8... s with +-20% jitter until the room closes. On `hello` the server rebinds the seat and sends
  `welcome` with the full view; the client rebuilds `CM.match` from it (section 6). Intents carry `v`, so
  anything sent before the drop and replayed after it is rejected as `stale` instead of applied twice.
  Runtime updates drop sockets after up to 20 min [2], so this path is routine, not exceptional.
- **Opening the page again.** If `cm.online` is less than 4 h old, the title shows "Return to room KXRT";
  it calls `resume()`, which opens the socket and sends `hello`. A 4004 or `bad_token` clears the entry.
- **Liveness.** A phone that dies silently leaves a half-open socket with no close event, and pings are
  answered without waking the object. So while a match is live the alarm also fires every 30 s; a socket
  whose last auto-response (`getWebSocketAutoResponseTimestamp`, UNVERIFIED: not in the research notes,
  check the docs in F2) is over 45 s old is closed, which starts grace.
- **Grace.** When a seat's last socket closes during a live match, `graceUntil = now + 120 s` goes out in
  `lobby`; the opponent's bar shows "Reconnecting 1:54". Clocks keep running. If the seat is back in
  time, grace clears. If not: `<other> seat wins (middle dot) abandoned` (same wording pattern as
  session.js results; `CM.moments.describe` gains "by abandonment").
- **Both seats gone** (server restart, both phones locked): grace timers pause while nobody is
  connected; clocks still run; room expiry rules apply. The first seat back restarts the other's grace.
- **Leaving.** Menu > Leave match asks for confirmation and sends `leave`, which counts as resignation.
  **Resign** works for either seat at any time in `play` or `duel` (today only the active seat,
  audit section 3). Lobby leave frees the seat; the creator leaving the lobby closes the room.

## 5. Clocks over the network

- **Truth.** The server stores `clocks` (ms left at `since`), `running` (seat or null) and `since`
  (epoch ms, `Date.now()`). Time left for the running seat = `clocks[seat] - max(0, now - since)`.
  `Date.now()` in Workers is said not to advance during pure computation, only across I/O (UNVERIFIED:
  not in the research notes); if true it only rounds sub-millisecond work and does not matter here.
- **Which clock runs.** `play`: the seat controlling the army to move (`controller(s, s.turn)`, so
  Borrow/Swap behave as today). `duel`: `fight.chooser`; the attacker's clock stops when it picks and the
  defender's starts. Promotion is local to the mover's client and is thinking time, as today. Increment
  and the Pocket Watch +5 s go to the mover once, at commit (session.js:208). Nothing is unclocked.
- **Settle.** On commit the server stops the mover's clock at the frame's arrival time, then starts the
  next one with `since = now + 260 ms` (480 ms if a card was played), mirroring table.js:539. No curtain
  and no reveal click online. Duel picks get no allowance: the defender's clock starts when the
  attacker's pick is committed (`since = now`), as in session.js:170-177.
- **Flag-fall.** Any intent first charges the running clock; at 0 the intent is refused and the match
  ends `<other> seat wins (middle dot) time` (session.js:63 wording). With no intent, the DO alarm fires at
  the flag time. One alarm per object (UNVERIFIED: [30] backs only at-least-once delivery and
  constructor-before-alarm; taking the minimum is correct either way), so after every change the server
  sets it to the earliest of: flag time, earliest `graceUntil`, `expiresAt` (null while playing), each
  seat's `hello` deadline, the next 30 s liveness check while live. Alarms are at-least-once, so the handler recomputes from
  stored times and is idempotent. Alarm wake-up from hibernation: documented [30], confirm in `wrangler
  dev` (F2 check).
- **End check in chunks (R1).** A commit checks the null card plus the first `CHUNK` distinct playable
  cards of the next seat (`ending(s, chunk)`); a world win or an escape is final at once. A mate or
  stalemate with cards left is stored as `room.pending` and the alarm is set to a time already past, so
  each alarm checks the next `CHUNK`. An escape allows the match to continue unless the committed position
  occurred for the third time. With no escape, the stored mate or stalemate takes precedence. Either ending
  uses the clocks as of commit and sends its own `update [over]` (`v` +1). While pending, only a move
  that would be accepted can prove an escape immediately. Every other intent (draw response, resign, leave, a
  rejected move, ready) waits (at most 8 per seat; more get `bad_request` at once) and is replayed in order
  afterwards: at its own arrival time if the game went on (a resign before a flag still wins), at once
  after a result, so a waiting resign then gets `bad_request` and a leave closes the room, as after any result. Flag-fall and grace expiry wait for the
  check. The client holds an `over` that arrives while the last move still animates until `settle()`.
- **Latency.** No lag compensation in v1: a move costs the mover the time until it reaches the server,
  and the opponent's next clock starts before the move reaches them (one-way latency, typically tens of
  ms). For Bullet with no increment that is about a few seconds over a whole game at 50 ms each way;
  acceptable between friends. The client measures RTT from `ping`/`pong` and the menu shows it. If it
  matters in play, add per-move compensation capped at 300 ms (open question Q3).
- **Display.** Each `update`/`welcome` carries both clocks as of `now`, `running` and `startsIn`
  (`since - now`, 0 to 480 ms). The client stores `performance.now()` at receipt and counts the running
  clock down locally on the existing 200 ms tick, starting `startsIn` ms after receipt;
  it clamps at 0.0 and never declares a result; the server's `over` does. Drift is corrected by the next
  message.

## 6. Client: session.js online mode

One new module variable `link` (null in Pass & Play) and one new `CM.match` field `seat` (null in Pass &
Play). Every online branch is a guard at the top of a function, `if (link) return online...(...)`, so the
Pass & Play bodies below stay textually and behaviourally the same.

| Function | Pass & Play | Online (`link` set) |
|---|---|---|
| `start()` | unchanged | not used; matches start from `receive` |
| `select`, `arm`, `promote` | unchanged | also return false unless `activeSeat() === M.seat`; clock not charged (`charge` returns false online) |
| `attempt` | unchanged | sends `move {v, from, to, card: armed() or null, promo}`, sets phase `resolving` (input locked) and waits; no optimistic board change; any `error` unlocks (phase from the last view) |
| `duelChoose(n, seat)` | unchanged | sends `duel {v, pick}` if `seat === M.seat === fight.chooser` |
| `settle()` | unchanged | after the table's animation: phase from the last view (`play`, `duel`, `over`); for `play` emits `reveal {seat: M.seat, newest}` (`newest` = own fresh card or null) only when `M.seat` becomes active; never emits `handoff` |
| `reveal()` | unchanged | returns false |
| `resign(seat)` | unchanged (argument ignored) | sends `resign` |
| `tick(ms)` | unchanged | display countdown only, emits `clock` |
| `quit()` | unchanged | also detaches the link |
| new `attach({seat, send})`, `detach()`, `receive(msg)` | not called | see below |

`receive(welcome)`: `generation++`, `Object.assign(M, blank(), fromView(view))`, `M.seat = seat`,
emit `start {format, preset, online: true}` (screens rebuild from it, as at match start), then re-emit the
current `duel` stage or `over` if the snapshot is in one. `receive(update)`: copy the view into `M`
(opponent hand and both decks become arrays of `null` of the right length, so every count on screen
still reads `.length`), set phase `resolving` if the events include `move`, then emit the events in order
with the existing `dispatching`/`settleQueued`/`generation` guards. `fromView` lives in session.js;
the socket, backoff, token storage and lobby state live in a new `app/core/online.js` (`CM.online`:
`create(settings, nickname)`, `join(code)`, `ready(deck)`, `resume()`, `leave()`, `state()`; bus event `net`
`{state: 'connecting'|'lobby'|'playing'|'reconnecting'|'closed', code, seat, lobby, error}`).
Server URL: `app/core/config.js` uses `<meta name="cm-server">` in production and ignores `?server=`
there (a shared `?server=wss://evil` link would hand an attacker the deck, RNG and result). Only on
localhost, 127.0.0.1 and `file://` origins does it read `?server=` (tests), else `ws://127.0.0.1:8787`.

Screens: the table orients to `armyOf(M.seat)` and the hand always shows `M.seat`, when `M.seat` is set;
otherwise the active seat as today (table.js:396-407, hand.js:69-70, 499).

## 7. UI changes (existing look, existing component kinds)

- **Setup.** The Online tile unlocks (drop `is-locked`, `disabled`, Soon badge; setup.js:38-41). With
  Online selected: time control and table rules stay; the two deck slots become one ("Your deck", White);
  the primary button reads **Create room**; a quiet button **Join with a code** sits beside it.
- **Online screen** (`app/screens/online.js`, new screen in the existing router, panels and buttons):
  - Create: after Create room, a panel with the code in the display serif at large size, **Copy**
    (quiet), "Share this code with your friend", the settings summary, expiry countdown, Cancel, and
    **New code** (quiet; cancels this room and creates another with the same settings, which also
    removes a stranger who took the seat).
  - Join: code field, **Join** (primary), inline error line. After joining: settings summary, deck slot
    with Edit (to the collection for the seat), **Ready**.
  - Lobby status lines: "Waiting for your friend", "Friend joined - choosing a deck", "Starting".
- **Title.** When `cm.online` is fresh, a menu item "Return to room KXRT" (same menu item kind).
- **Table and moments online.** No handoff curtain. Duel: the non-chooser sees the existing sealed view
  with "Waiting for Black" instead of "Hand over the device". Game over: **Rematch** (sends `ready`; shows
  "Waiting for your friend" until both), **Leave room**. Menu: Resign (confirm dialog), Leave match
  (confirm, counts as resign), How to play; no pause (clocks cannot pause online).
- **Connection states.** Opponent bar: "Reconnecting 1:54" in the bar's existing secondary text slot.
  Own connection lost for over 3 s: a non-dismissible `CM.shell.dialog` "Reconnecting" with Leave match; it closes itself on `welcome`. Errors use the existing inline text
  style on the online screen and `CM.shell.toast` in the match. Copy for each error code is in the
  writer brief (section 9, B1).

**Needs user approval** (new component kinds):
1. A text input for the code (the UI has no text field today). Proposal: one 4-6 character field in the
   display serif, wide letter spacing, cream on felt, gold focus ring; `autocapitalize="characters"`,
   `autocomplete="off"`, `inputmode="text"`.
2. Optional, can be dropped: a large code display built from letter tiles (card-back styled). Fallback
   with no new kind: display-serif text in an existing panel (the plan above).

## 8. Test plan

Existing checks must keep passing with unchanged counts, except where a batch changes that screen on
purpose (setup's Online tile) and says so: `node --test tests/engine.cjs` (19), `node tests/audit/smoke.cjs`
and `--reduced` (includes flow.html 227), `node tests/audit/{title,table,hand,moments,collection}.cjs`.
No `game.js` change, so no new engine tests are needed; if any rules-adjacent helper is added, it gets
an engine-style test in `server/test/`.

New, all runnable without a Cloudflare account:
- **Server unit** (`cd server && npm test`, `node --test`): code generator (alphabet, uniformity bound,
  blocklist, 4-6 length parse); settings and deck validation (each preset/format, bad ids, over quota);
  protocol schema: string, float, negative, out-of-range and `__proto__` values for `from`, `to`, `pick`,
  `v`, `card`, `promo`; `server/wrangler.jsonc` does not contain `TEST_HOOKS`; reducer: `v` unchanged by
  lobby changes, `expiresAt` null while playing; every intent's rejections (`stale`, `not_your_turn`, `illegal`, bad promo, unplayable or absent
  card), duel sequencing and clocks, increment and watch bonus, flag in play and in duel, resign by the
  waiting seat, abandon after grace, both-gone pause; views: for every event in scripted games, the
  serialized view and events for seat X contain none of Y's hand ids, no deck order, no `choices`;
  generated engine text equals `game.js`.
- **Parity** (`server/test/parity.test.mjs`): loads `app/core/session.js` in Node `vm` with stub `CM`
  (bus recorder, decks returning given lists, settings) and plays the same seeded scripts through
  session.js and match.js: ordinary chess to mate, stalemate, each victory card (Trial by Combat duel to
  both outcomes, Crown Run, Claim the Throne), Chaos die 6 and dormant, Borrow and Swap including the
  Treaty-on-mating-ply wording, promotion and underpromotion, en passant. Asserts equal `s`, hands,
  decks, scores, `result`, `lastMove` and event names/payloads (draw unredacted) after every ply.
- **CPU** (F2): worst-case `legal` + `ending` per move (mate found with a full Rapid hand of 18) timed
  in Node and inside `wrangler dev` (log `performance.now()` deltas around the handler). Gate: under
  10 ms, the Workers Free CPU limit that may apply (comparison.md section 5). `wrangler dev` does not
  enforce that limit, and local alarm and hibernation behaviour may differ from production, so these are
  recorded in status.md as local evidence; R1 closes only after `wrangler tail` numbers from the first
  deploy.
- **Room integration** (`server/test/room.int.mjs`): starts `npx wrangler dev --var TEST_HOOKS:1 --var
  ALLOW_FILE_ORIGIN:1`, two Node 22 WebSocket clients: create, join (good, bad, full, expired, rate
  limited incl. the global failed-join budget, wrong protocol, bad Origin), joined seat freed with no
  `hello` in 30 s, ready, seeded game, hello timeout, socket replaced, frame flood closed 4008,
  reconnect and `welcome` snapshot, stale replay rejected, opponent drop does not make a move `stale`,
  every rejected intent followed by `welcome`, a match past 15 min and past 4 h of room age (`debug
  shift`) stays open, flag-fall by alarm with no traffic, grace expiry, rematch with colour swap, expiry
  deletes storage.
- **Two browsers** (`tests/audit/online.cjs`, uses `tests/audit/cdp.cjs`): starts wrangler dev, opens two
  Chrome pages (`?server=ws://127.0.0.1:8787`): setup Online, create, read the code from the DOM, join on
  page 2, ready, play 1.e4 e5 and a card move by real mouse input, a seeded Chaos draw and a duel.
  Privacy: enable `Network` on both pages, parse every `webSocketFrameReceived` payload as JSON and
  allow card ids only in listed fields (`move.card`, `world.id`, `s.mode`, `lastMove.card`/`world`, the
  seat's own `hand` and `draw.id`); a substring search would trip on ids like `duel`, `hill`, `race`,
  `swap`. Seeded games give the opponent cards that never become public, and no DOM node shows one. Reconnect: reload page 2 mid-match, it
  returns to the same position. Resign by the waiting seat; rematch swaps colours. Reduced-motion run.
  Phone width 390 px for the online screen.

## 9. Build batches (stage 2)

Mode: balanced. Foundations are core code (sync, data layer, security-sensitive): opus high writers,
one opus high reviewer, one fixer. Feature batch: sonnet medium writers, one sonnet medium reviewer,
sonnet high fixer. Each writer gets a brief in `tasks/m2/` naming the skills to load
(`engineering:system-design` for F, `engineering:testing-strategy` for tests, `frontend-design:frontend-design`
for UI) and its checks.

| Step | Owner files | Checks |
|---|---|---|
| F1 server rules | `server/package.json` (wrangler devDependency, scripts gen/dev/test), `server/scripts/gen-engine.mjs`, `server/src/match.js`, `server/src/view.js`, `server/src/protocol.js` (validation, codes), `server/src/codes.js`, `server/src/blocklist.js`, `server/test/{match,view,codes,protocol,parity}.test.mjs`, `.gitignore` (`server/src/gen/`, `server/.wrangler/`) | `cd server && npm test`; existing suite unchanged |
| F2 room and worker | `server/wrangler.jsonc` (ROOM, GATE bindings; migration v1 `new_sqlite_classes`; vars), `server/src/worker.js`, `server/src/room.js`, `server/src/gate.js`, `server/test/room.int.mjs` | F1 checks + `npm run test:int` against `wrangler dev`; CPU numbers and alarm wake from hibernation recorded in `docs/status.md` as local evidence |
| F3 client core | `app/core/session.js` (online guards, `attach`/`detach`/`receive`, `M.seat`), `app/core/online.js`, `app/core/config.js`, `index.html` (two script tags), `tests/online-flow.html` (fake link: feeds recorded server messages, checks events and `CM.match`, unlock after `error` with and without a following `welcome`, `reveal` only for `M.seat`) | full existing suite with unchanged counts; new flow page |
| Review F1-F3, fix, re-review the fixer's diff | | all of the above |
| B1 online screen | `app/screens/online.js`, `app/styles/online.css`, `index.html` (screen tags), copy for every error code | `tests/audit/online.cjs` lobby part; 390 px and dark checks per global rules |
| B2 setup and title | `app/screens/setup.js`, `app/styles/setup.css`, `app/screens/title.js` | title audit; setup in smoke |
| B3 table and hand | `app/screens/table.js`, `app/ui/hand.js`, their CSS | table and hand audits unchanged; local-seat orientation case in `online.cjs` |
| B4 moments | `app/screens/moments.js`, `app/styles/moments.css` (no curtain online, duel waiting, rematch/leave, resign confirm, reconnect dialog, "by abandonment") | moments audit unchanged; online.cjs duel and over parts |
| B5 e2e | `tests/audit/online.cjs` | the whole file passes, plus the full existing suite once |

Then one sonnet visual review of the changed screens, the commit, and `docs/status.md`. Deploy (Cloudflare
account, `wrangler deploy`, Vercel meta tag, `ALLOWED_ORIGINS`) is a later step and needs the user's yes.

## 10. Open questions and risks

Resolved by the user (2026-12-10):
- Q1. 4 letters with the global failed-join budget.
- Q2. The code text field is approved; the created code shows as plain display-serif text (no letter tiles).
- Q3. No lag compensation in v1 (my call, recorded in status.md).
- Q4. Grace stays 120 s.
- Q5. Room settings apply only online; the joiner's own saved settings are restored after the match.

Risks:
- R1. **DO CPU limit on Free is unverified** (30 s per message vs Workers Free 10 ms; comparison.md
  section 5). `ending()` scans every card in the hand across all pieces; a mate with a full Rapid hand is
  the worst case. Measured locally in F2 before any UI work; closed only after `wrangler tail` on the
  first deploy. Mitigated (user cannot pay, so Workers Free stays): the end check runs in chunks of
  `CHUNK` = 3 cards, one chunk per invocation (section 5), exact by construction because `ending()` gives
  the same mate/stalemate string whatever the hand; parity and unit tests compare it with the full-hand
  `ending()`. Local `wrangler dev`: worst invocation 3 ms vs 11 ms unchunked in the same run. Still
  unverified: production CPU and alarm latency between chunks (`wrangler tail` on the first deploy).
  Accepted: the mover can time how long a pending check takes, which leaks a little about the order of the
  opponent's hidden hand. Accepted: a reconnect within the ~100 ms pending window shows `fresh: true`.
- R2. **Drift** between `match.js` and `session.js` commit logic. Parity test (section 8) is the guard;
  any future rule change must touch both and pass it.
- R3. **Quota exhaustion.** Free plan fails hard at 100,000 requests/day [1]; a script hammering the
  Worker could take the game offline for the day. Gate limits (per IP, global failed joins, upgrades) and
  the per-socket frame bucket help only partly: rejected requests still count. Accepted at this scale; revisit at deploy (Cloudflare WAF rate rules, UNVERIFIED on Free).
- R4. Mobile browsers kill background sockets; covered by reconnect and grace, untested on real iOS and
  Android (not available here).
- R5. Things to confirm in `wrangler dev` early (F2): alarm wakes a hibernated object [30], `wrangler dev`
  with no login [26], `CF-Connecting-IP` presence, `Origin: null` from `file://`, auto-response `ping`,
  `getWebSocketAutoResponseTimestamp`. All local evidence; re-check on the first deploy.
- R6. Clocks shift by network latency (section 5); visible mostly in Bullet.
