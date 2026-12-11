# Status — UI v3 redesign (complete; playtest 1 done; motion and art passes done)

Repo: https://github.com/HarvyLiu/chaosmate (public), branch `main`. Old UI preserved on branch `backup/ui-v2`. Vercel: CLI 68.9.0 installed, not linked or deployed (user: finish the game first).

## What exists
- **Engine:** `game.js` (35 cards, rules; changed in M3 stages 1 and 2, see below), `pieces.js`, `card-art.js`; `tests/engine.cjs` 88 tests.
- **Core:** `app/core/` bus, settings, decks, session (DOM-free match controller with phases and `settle()`), shell (router with View Transitions, dialogs, toast, fullscreen + orientation lock, viewport classes, clock loop, `CM.motion`). `app/ui/card.js` + `cards.css` card frame.
- **Screens:** title + setup (A), table (B, board centred, persistent DOM, FLIP piece motion), hand (C, Hearthstone-style fan with stationary hit slots, inspect dialog), moments (D, handoff curtain, chaos die, world banner, duel, promotion, game over, pause, how to play), collection (E, deck builder).
- **Spec:** `docs/design/ui-v3.md`; research `docs/research/ui-v3.md`; briefs `tasks/v3/`.

## Checks (run from repo root; all pass at last run)
`node --test tests/engine.cjs` (61) · `node tests/audit/smoke.cjs` and `--reduced` (18 each, includes `tests/flow.html` 248 and `tests/online-flow.html` 130) · `node tests/audit/{title,table,hand,moments,collection,fx}.cjs` (168 / 120 / 304 / 304 / 79 / 34; title +12 for the Online tile and Return item; fx since M3 stage 3; latest counts in the newest section below). Smoke was 16 before M2; +2 for the online-flow page. Online: `cd server && npm test` (86) and `npm run test:int` (19 cases, starts wrangler dev on 8787), `node tests/audit/online.cjs` (3056, starts wrangler dev on 8787 and a static server on 8897; run alone). Card plate contact sheet: `node tests/audit/plates.cjs [ids|all] [--draft dir] [--out png]` (a picture, not a check).

## Lessons from this milestone (read before the next one)
- **Frame checks:** headless Chrome on this machine stalls ~350–420 ms in DXGI Present (GPU process) on some frames; a visible window shows 4–21 ms for the same flow. Audits therefore assert main-thread work per Long Animation Frame (`page.jank`, worst < 50 ms) and only log rAF gaps. Don't chase rAF gaps from headless runs.
- **Encoding:** the Windows code page corrupted "…" and "·" into U+FFFD in agent-written files. Write non-ASCII in JS strings as `\u` escapes; grep for U+FFFD before committing.
- **Parallel writers** share one working tree, so mid-run shared-check failures are often another writer's half-finished file; integrate and re-run everything at the end.
- Integration contracts that mattered: `cover` bus signal (moments → table flip / hand rise), `CM.moments.describe` result wording, `settle()` timing (260/480 ms, 150 ms reduced).

## Decisions made
- Rebuilt UI/UX from scratch on an event-driven core; mechanics frozen (user: "machanics can stay").
- Board centred with equal 240 px side columns on wide screens; objective card is the right-column anchor; opponent hand count and deck pile live in the player bars.
- Clocks run during promotion (as v2), pause in resolving/handoff/duel/over.
- Played card is public; its fading copy may remain during the handoff.
- Compact-landscape hand is a vertical cascade of 4 + "+N" opening a two-row spread; portrait hand cards 132 px.
- Collection info button sits in the rarity band (discoverable on touch).

## Playtest 1 (2026-12-10, local, two players on one device)
Verdict: fine to move on. Chess board, pieces and their motion were called great.

**Fix now** (done in the motion polish pass right after the playtest):
- Title page needed refinement.
- Card hover in the hand and on the title wasn't smooth (unlike the chess pieces).
- Choice menus (time control, table rules, ...) snapped. The highlight should glide to the new choice with ease-in-out. Check the rest of the UI for other abrupt changes.

**Future improvements** (not scheduled; plan before building):
- VFX for casting cards and for special board events, to make play more fascinating and more chaotic. Probably SFX too.
- More cards (the current 27 are enough for tests).
- New card mechanics: draw a card, summon an extra pawn, return a used card to the deck, and similar.
- A mana-style resource (like Hearthstone): several cards per turn, limited by what you can spend. This changes core rules (`game.js`, card text, turn flow), so it needs a design doc and engine tests first.

What the motion polish changed (same look, new timing):
- Tokens `--dur-glide` 340 ms + `--ease-glide` (ease-in-out) for anything travelling between choices; `--dur-lift` 280 ms + `--ease-lift` (ease-out) for hover rises, `--dur-settle` 240 ms back. All 0 under reduced motion.
- `CM.motion.glide(group)` (shell.js): one sliding thumb behind any group of `aria-pressed` buttons; used by setup time control and table rules, collection seat switch and rarity chips.
- Hand: the card leaving hover keeps a raised layer (`is-settling`) until it has settled, so it no longer pops behind its neighbours. Title fan: a hovered card keeps its tilt and stacking order (user, after the pass), rises 18 px and its neighbours ease 12 px aside.
- Title: gold diamond marker glides between menu items; secondary buttons brighten on hover.
- Setup: rule description and the Chaos worlds row fade in instead of snapping. Collection: filtering slides kept cards and fades new ones in.

## Art pass (2026-12-10, after playtest 1)
User: the title and some card art looked out of style with the table. Review in `docs/review/` (title and card reviews, mockups), direction in `docs/design/art-direction.md`. User chose title Direction A and a redraw of all 27 cards.
- **Title (Direction A):** the table itself. Felt plus the setup lattice, a dimmed 5 x 4 board corner tilted -8 degrees bleeding off the right edge, with the real `chessman()` white rook and black knight and the gold card-target diamond; the fan lies on the board. Flat cream wordmark (game serif, one hard 6 px felt edge); the "Chaos" letters sit at fixed tilts and land twice as askew on entrance (the screen's one moment, replacing the sheen). Tagline has no gold word. `kingdom.svg`, the mist and the night scrim are gone; the title audit's moon and mist checks became a board-is-decorative check and a card-bob pause check.
- **Cards:** all 27 plates redrawn by four sonnet writers to `docs/review/plate-brief.md`, then fixed after review. Storybook subjects kept (boots, watch, frog legs, cloche...), but drawn with the game's own chessman geometry, on a felt checker instead of a starry night, in the table palette, with the subject large and its head in the top half; move cards end in a dashed path and the gold target diamond. Plate order (card numbers) unchanged.
- Decision (mine): kept the illustrative style instead of the art direction's 6-shape diagram rule, because the mockups showed that rule made plates sparse. Drafting format kept for future cards: inner-SVG fragments checked with `plates.cjs --draft`, then pasted into `card-art.js`.
- Lesson: SVG children are not clipped by their own viewBox for `getBoundingClientRect`, so art that spills past 160 x 104 fails the collection overflow audit. Keep every shape inside the plate.

## M2 online room codes (stage 2 built 2026-12-10; not deployed)
- Research: `docs/research/online/` (code-audit, websocket-hosts, managed, p2p, comparison). Design: `docs/design/online.md`.
- User decisions: host = Cloudflare Durable Objects (one room object is the authority); `wrangler` as a devDependency in `server/` approved for stage 2; static site stays on Vercel, socket to workers.dev; server-kept clocks with no unclocked stalls; codes are 4 letters (no I/O) with per-IP and global failed-join limits; code typed in a new text field (approved), shown as plain serif text; 120 s disconnect grace; joiner's own settings restored after an online match.
- Facts that shaped it: hosted PartyKit shut down 23 Oct 2026; Supabase Free projects pause after 7 days without database activity; Workers forbid eval/new Function, so game.js is wrapped by a generated ES module; `ending()` needs both hands, so only a full-state authority can decide game end.
- Stage 2: follow docs/design/online.md section 9 (F1-F3 foundations, review, fix; then B1-B5). The user asked for a separate workflow for stage 2. Run the full suite before each commit; push at the end of the milestone; deploy is a later step (ask first).
- Decision (mine): no lag compensation in v1 (clocks shift by network latency, mostly visible in Bullet).

## M2 local evidence (F2), 2026-12-10
Local only (`wrangler dev` 4.172.1, workerd 1.20261207.1, Node 26.15.0, Windows 11), not production. Re-check on the first deploy (`wrangler tail`).
- `wrangler dev` with no login: yes. Local Durable Objects ran with no account prompt.
- An alarm wakes a hibernated object: yes. Tested with a throwaway DO: a socket was open, an alarm was set 25 s ahead, then everything stayed idle. The constructor ran again (new instance, `getWebSockets()` = 1) just before `alarm()`, which then sent on the still-open socket.
- `getWebSocketAutoResponseTimestamp(ws)` exists (also in workers-types). It is null before the first ping, then the time of the last auto-response, and it survives hibernation. `setWebSocketAutoResponse` answers `ping` with `pong` without calling `webSocketMessage`.
- `CF-Connecting-IP`: wrangler dev sets 127.0.0.1 when the client sends none, and passes a client-supplied value through unchanged. (Production Cloudflare sets it itself.) The integration test uses this to give each case its own loopback address.
- Origin: Node's fetch and WebSocket send no Origin unless given one. A Chrome 158 page opened from file:// sends `Origin: null` on the WebSocket upgrade, on a GET fetch and on the CORS preflight of a JSON POST. The Worker refuses a missing Origin (403) and allows null only with `ALLOW_FILE_ORIGIN=1`.
- CPU (R1; superseded by the chunked end check below). Worst case: the mating move while White holds a full Rapid hand of 18 (17 distinct playable cards plus 1 copy; none escapes, so `ending()` scans them all).
  - Node (F1a, through `intent()`): cold 7-8 ms, median 2.1-2.3 ms.
  - wrangler dev, rules part (`match.intent`) of that move, 5 games per run, 3 runs: 10/8/5/6/6, 27/16/14/10/11 and 10/7/5/6/5 ms. The first full run logged 21 ms for the whole handler. Quiet moves take 0-1 ms.
  - So locally the first mate in a fresh isolate is at or over the 10 ms gate, and up to 27 ms with other writers' processes on the machine. wrangler dev does not enforce the limit and runs with an inspector attached. Decide at deploy from `wrangler tail` numbers: Workers Paid (ask the user) or a cheaper end check.
- `performance.now()` in local workerd has 1 ms resolution and advances during computation.
- Quirk: a socket that never received a frame and is then closed by the server (10 s hello deadline) shows the close in Node only about 10 s later; its readyState turns CLOSING at once. Sockets that had traffic see the close at once.

## M2 foundations lessons (committed 90863e1, 2026-12-10)
- Process: F1 split into F1a (engine module, reducer, views, parity) and F1b (protocol, codes) so each writer stayed near 50 turns; F2 started after both. The main session ran the one approved install (wrangler) before the workflow so no writer raced on `npm install`.
- Re-review caught a regression the first fix introduced: counting upgrades against the global failed-join budget closed the code-existence oracle but let anyone block every reconnect. Fixed by a `tok.<token>` subprotocol that lets only a seated player's upgrade past an exhausted budget (same 429 otherwise). Design doc amended (update.seat, upgrade budget, subprotocol).
- `update` now carries the receiver's `seat`, because seats swap on rematch and a reloaded client cannot infer its new seat.
- Tests that compare decks across seats must save different drafts first: with no draft, both seats get the same starter list and the assertion is vacuous.
- Start wrangler with `node node_modules/wrangler/bin/wrangler.js dev ... --persist-to <tmp>` so `taskkill /T` stops it on Windows and parallel runs don't share state; one port per writer.
- The moments audit's reduced-motion duel check can fail under machine load; re-run alone before treating it as a regression.
- Vercel (from the parent session, 2026-12-10): the user imported the repo into Vercel (Git integration, Hobby), live at https://chaosmate.vercel.app; preset Other, root `./`, no build or install command, so every push to `main` deploys the static site. No root `package.json` (it would trigger an install/build); npm stays inside `server/`. `.vercelignore` keeps `server/`, `tests/`, `tasks/`, `docs/` unpublished. With no room server deployed, the `cm-server` meta is empty and `CM.config.server()` returns null, so Online must show as unavailable. Never run `vercel link`/`deploy` here.

## M2 stage 2 result (2026-12-10)
- Built: `server/` (Cloudflare Worker + Room/Gate Durable Objects, pure reducer `match.js`, views, protocol, codes); client `CM.online`, `CM.config`, session.js online guards; online screen (create, join with the approved code field, lobby), Online tile and Join in setup, Return to room on the title, own-seat table and hand, duel waiting, online game over with Rematch/Leave room, match menu with Resign/Leave/RTT, Reconnecting dialog, "by abandonment".
- Production today: Vercel serves `main` with an empty `cm-server` meta, so the Online tile shows locked with "Not available yet" and Pass & Play is unchanged. Online goes live only after a Cloudflare deploy plus the meta tag (needs the user's yes).
- Process: two workflows (foundations 7 opus high agents; features 8 sonnet agents), one extra opus fixer round for a regression the re-review found, one sonnet high visual fixer.
- Lessons: `.btn`'s display rule overrode `[hidden]` (empty gold button in the duel waiting view, creator-only button shown to the joiner); `base.css` now has `.btn[hidden]{display:none!important}`. Only the visual review caught it: DOM audits saw the attribute and passed, so check computed visibility, not attributes. Chrome sends `Origin: file://` (not `null`) for some file:// requests, so the online e2e serves the repo over http://127.0.0.1. A reviewer used `git stash`/`pop` despite the rule (restored cleanly); repeat the no-stash rule in reviewer prompts.
- R1 (CPU), was open: the worst-case mating move with an 18-card Rapid hand took 13-20 ms inside `wrangler dev` (Node: about 2 ms median, 7-8 ms cold) against the 10 ms Workers Free gate. The user cannot pay, so Workers Free stays.
- R1 fix (2026-12-10): chunked end check in `server/src/match.js` (design sections 5 and 10 R1). A commit checks the null card plus the first `CHUNK` = 3 distinct playable cards; a mate/stalemate with cards left is stored as `room.pending`, and each alarm (set to a past time, so it fires at once) checks 3 more. Result identical to `ending()` with the full hand (unit tests over seeded games and 300 random sparse endings at chunk 1/2/3, parity with drained alarms at CHUNK and 1). While pending only an acceptable move acts; resign, leave and everything else wait and replay in order; flag-fall waits. The mate arrives as its own `update [over]` (v+1); session.js holds an `over` that arrives while the move still animates until settle().
- R1 local evidence (`npm run test:int` CPU case; rules part of each invocation; ms at 1 ms resolution; 5 games per row). Same run, fresh servers: chunked mating move 3/2/2/2/2, alarm chunks (5 per mate) max 3, unchunked mating move 11/7/6/6/5 (0.27). Two isolated CHUNK 3 runs gave the same 3 vs 11. CHUNK 4 (one run): 4 vs 11 (0.36), so CHUNK = 3. Inside the long-lived isolate after 15 other cases everything ran about 2x slower: mating move max 6, alarm chunks max 10 (handler 11) in one run and 7 in another, so a single alarm can still touch 10 ms locally. Client sees the mate 92-134 ms after its move in-suite. Node: 0.46 ms median per chunked invocation vs 2.0 ms unchunked. Unchunked baseline = a restart with `--var END_CHUNK:0` (TEST_HOOKS only). The int run's per-handler maxima (e.g. alarm 20 ms, close 22 ms) are wall time including storage I/O and the unchunked baseline case, not CPU. Not verified: production CPU (`wrangler tail`) and production alarm latency between chunks.
- Not tested: production Workers (CPU, alarms, hibernation, headers), real phones, Safari/Firefox, a real browser reconnect after a network drop (only reloads), flag-fall by alarm in the browser e2e (covered in test:int), compact landscape setup with the locked Online tile; the lobby New code button has no automated check.

## M2 first deploy (2026-12-11, user's yes)
- Cloudflare: the user logged in (`wrangler login`, OAuth). `wrangler deploy` from `server/` (wrangler 4.172.1) to the free workers.dev address; the account subdomain was renamed to `chaosmate-play` (dashboard, user's request) so the public address is https://chaosmate.chaosmate-play.workers.dev and `index.html`'s `cm-server` meta points at its wss URL; secret `GATE_KEY` set with `wrangler secret put` (random, not stored anywhere else; rotate by putting a new one). `ALLOWED_ORIGINS` now includes https://chaosmate.vercel.app. Workers Free plan; nothing paid.
- Smoke: no Origin gives 403; an unknown code gives 404 `not_found`. A Rapid game from local pages (Origin http://127.0.0.1) against production: create, join, ready, 19 plies, a fool's-mate pattern with 9 cards in White's hand (a card escaped, so play went on, as `ending()` would say).
- **R1 production evidence** (`wrangler tail --format json`, `cpuTime` per invocation): WebSocket messages max 4 ms (median 1, n=26), alarms including end-check chunks max 2 ms (n=5), POST create max 6 ms, join max 3 ms, RPCs max 1 ms. All under the 10 ms Free limit; no `exceededCpu` outcome. `performance.now()` does not advance during computation in production (the CMTIME log reads 0), so tail's `cpuTime` is the measure. Not measured in production: a mate against a full 18-card hand (needs the TEST_HOOKS seed, off in production).

## Playtest 2 (2026-12-11, automated, both seats)
- Report: `docs/review/playtest-2.md` (findings only, nothing fixed). All 27 cards and every result type reached in Pass & Play, local online and one production game. Top items: Cold Feet / Broken Compass promote a pawn on its own back rank (high), a hovered hand card swallows clicks on the nearest two ranks, and online Continue after a non-final duel does nothing for 6 s.

## Playtest 2 fixes (2026-12-11)
User: fix findings 2-5, 8 and 10; Cold Feet first, then (user) "cold feet could stay ... a feature instead of a bug, as it is chaos", "but later raise their rarity".
- Kept: Cold Feet / Broken Compass stepping a pawn back onto its own home rank promotes it. Pinned by an engine test (tests/engine.cjs, 20 tests). **To do (user):** raise the rarity of Cold Feet and Broken Compass to fit this; it changes deck quotas, starter decks, saved drafts and test decks, so it waits for its own change.
- Fixed: a hovered/armed hand card no longer takes clicks meant for the board (hit area capped at the board edge, re-laid out on every window resize); online duel Continue closes at once; the seat that stays gets the new closed reason `friend_left` ("Your friend left the room."), the leaver still gets `left`; curtain names the scorer when it is not the mover ("+3 points to White"); Ashen Foal curtain says "Left a pawn on c3"; setup mode tiles paint their fill below the glide thumb so the highlight visibly glides (and lose the 1 px hover lift, which reintroduced the bug).
- Decision (mine): the mating move's own draw and Chaos roll stay unshown; they have no effect once the game is over.
- Deploy order: the static site (push to main, Vercel) must go before `cd server && npx wrangler deploy`; an old client shows "Cannot reach the server" for `friend_left`. Deployed after the push (user's yes): wrangler deploy, version ae320f73-b676-4efb-9215-a779029b59fb; production game checked: the staying player reads "Your friend left the room."
- Follow-up (pre-existing, not fixed): in compact landscape (844x390) the selected Online tile's check badge overlaps the word "Online".

## M3 chaos engine: stage 0 plan (2026-12-11)
Design: `docs/design/chaos-engine.md` (decisions D1-D9, stages, rules). Order stays: chaos engine, then Solo, then the tutorial.
- **User decisions:**
  - Scope: move-plus-effect cards, Pandemonium, fighter-style Trial by Combat, piece statuses.
  - No mana this milestone.
  - Cold Feet becomes Rare and Broken Compass becomes Mythic (home-rank promotion kept). The wider rarity table waits for Playtest 3 data.
  - Treaty ends any active loan, and Banners can't be played during a loan.
  - No duel if losing it would expose your king.
  - Claim the Throne wins only if the king still holds a centre square, not in check, at the start of your next turn.
  - VFX in CSS/WAAPI with synthesized WebAudio sound and a sound toggle.
- **Stages, each in a fresh session:**
  1. Foundations: the rule fixes, the rarity change with draft trimming, and an engine refactor (move sources, effects channel, used pile, duel rules into game.js, engine version check).
  2. Cards A: Second Post, Lost and Found, Drummer Boy, Pickpocket, Understudy, Rope Bridge, Royal Holiday, Pandemonium.
  3. FX, mockup first.
  4. Fighter.
  5. Statuses; Mines last.
  6. Playtest 3, recording which card decided each game.

  Stages 1, 2, 4 and 5 change `game.js`, so each needs engine tests first, the server tests, and a server deploy with the user's yes.
- **Decisions I made:**
  - Pandemonium is a fourth Chaos world, and Objective/Chaos is a label, not a new rank, so quotas and drafts are untouched.
  - Merging pieces is parked.
  - The fighter comes before statuses, because statuses are the riskiest change to check detection.
  - The duel rules move into game.js so client and server share them.
  - Saved drafts that break a new quota are trimmed, not replaced by the starter.
  - An engine hash in `hello` prevents client/server rule skew between a Vercel push and a wrangler deploy.

## M3 stage 1: foundations (built and deployed 2026-12-11)
Spec: `docs/design/chaos-engine.md` section 3 (amended in 3.2, 3.3 and 3.4). Built in the main session (no workflow; see the lesson below).
- **Rules (`game.js`, engine tests first):** Cold Feet Rare, Broken Compass Mythic. Treaty sets `loanMask = 0`. New `locked(s, card)`: Banners waits while a loan runs (`'loan'`), and Banners and Treaty wait when the mover also made the previous ply (`'twice'`). New `duelOpens()`: a capture whose lost duel would expose the king resolves at once as won, and `legal()` lost its defended-outcome gate. Claim the Throne wins at the start of the holder's turn, not in check. Order in `ending()`: throne, Crown Run, mate or stalemate.
- **Refactor (no behaviour change):** `targets()` reads `s.laws` (empty) as move sources, so `threat()` sees them. `lastMove.effects` (always `[]`) and `applyEffects()` (throws on any kind; stage 2 adds them). A public `used` pile per seat in session, match and view. `STAMINA` and `duelRound()` moved into `game.js`.
- **Drafts:** `CM.decks.get()` keeps the longest valid prefix of a saved draft and stores it back (`CM.decks.trim`); only a missing or non-list draft gives the starter.
- **Engine version:** FNV-1a 32 over `game.js` + NUL + `decks.js` with `\r` removed (a Windows checkout has CRLF; Vercel serves LF). `gen-engine.mjs` writes `ENGINE_HASH`. `CM.online` fetches the two script URLs the page loaded and sends `engine` in `hello`. A missing or other hash gets `error outdated` plus close 4001 before the hello is processed. The client stops but keeps the stored room, so after a reload "Return to room" works. Copy: "A new version is out. Reload to play."
- **Hand:** Banners and Treaty, when locked, show a "Waiting" seal (not "Dormant") with the reason in inspect.
- **User decision:** close the 3-plies gap by blocking control cards after a second ply in a row (the invariant test found it).
- **Decisions I made:**
  - Card texts are shorter than the design's: the design's 117- and 105-character texts overflowed the compact hand spread, where about 92 characters fit. They are "How to win: checkmate. Non-king captures open a secret duel unless losing would expose your king." and "How to win: start your turn with your king on a center square, not in check, or checkmate."
  - A missing engine hash counts as outdated.
  - The parity fuzz no longer requires a pending end check. Since D6, random games rarely mate a defender with 2+ playable cards; the full-hand tests still assert pending parity.
- **CPU (int CPU case, wrangler dev, local):** fresh servers: worst chunked invocation 3 ms vs unchunked 13 ms (0.23). Case 16, in the long-lived isolate after 15 cases: mating move max 11 ms, alarm chunks max 11 ms in the final run; an earlier run the same day gave 4 and 3. Same pattern as M2 (machine load and a warm isolate double it). Production must be re-checked with `wrangler tail` after the deploy.
- **Lessons:**
  - Write the invariant test before trusting a rule decision: D5 as written still allowed 3 plies in a row.
  - Card text has a length budget of about 92 characters (hand audit, 844 px touch spread).
  - `loanMask` bit 0 flips the current ply's controller. Fixtures that only need "a loan runs" should use `loanMask: 2`.
  - The browser test pages run on file://, so the engine hash is null there. Only `tests/audit/online.cjs` (http) checks a real hash against wrangler.
  - Process: the user wants every milestone or stage to open with a question-tool ask about running it as a workflow (global CLAUDE.md updated).
- **Deploy (user's yes):** pushed e4f3002 first; Vercel then served the new files and their hash matched the server's (`596e9500`). `wrangler deploy` (4.172.1) gave version 98ebbeef-2a1e-4309-9830-f0d960ac76ea. Production check from Node with Origin https://chaosmate.vercel.app: a wrong or missing hash gets `error outdated` and close 4001; the right hash gets `welcome`. Not measured in production: CPU of a full-hand mate (`wrangler tail` during a real game is still to do).

## M3 stage 2: Cards A (built and deployed 2026-12-11)
Spec: `docs/design/chaos-engine.md` section 4. Main session, no workflow (user's choice). Plan, law-strip mockup (`docs/review/law-strip.html`) and placement picker approved by the user before building.
- **Cards (`game.js`, engine tests first):** Second Post (draw), Lost and Found (shuffle a used card back), Drummer Boy (place a pawn on your second rank), Pickpocket (opponent discards at random), Understudy (swap two adjacent non-king pieces), Rope Bridge (a rook passes one friendly piece), Royal Holiday (king jumps as a knight) and Pandemonium (a fourth Chaos world: every move card played becomes a law for both sides). 35 cards. Texts at most 92 characters.
- **Effects:** `resolveMove` emits public `{kind}` entries; `applyEffects` makes the random choices and returns results (`draw`, `return`, `discard`, `place`). Session and server emit an `effect` event after `move`. `view.js` hides the id of the other seat's extra draw (in `lastMove.effects` and in events). New `cardReady()` is the one playability rule for hand, session and server.
- **Drummer Boy:** a `place` phase (clock runs) between the move and the commit; online the square rides in the move message (`place`, null for every other card; validated against `placements()`). When the move leaves the king in check, only squares that block it are offered; with none the card is unplayable.
- **Laws:** `s.laws` in Pandemonium only; `LAWFUL` = the 23 rank <5 cards except Watch, Phoenix, Borrow, Swap, Second Post, Lost and Found, Drummer Boy and Pickpocket (cards whose effect is not a move rule). Each law is added once. UI: a laws section under the objective (newest first, up to 6 rows, tap to inspect, "Laws in force" dialog); compact and portrait show a pill with rarity gems instead.
- **Plates:** 8 new plates drafted to `docs/review/plate-brief.md` (drafts in `docs/review/plates/`), checked with `plates.cjs --draft`, pasted into `card-art.js`. Weak spots: the Rope Bridge pawn is small, the Pickpocket coat reads as a dark blob.
- **User decisions:** Pickpocket's discard goes face up to the used pile; Understudy never puts a pawn on an end rank; Drummer Boy is legal when some placement saves the king; effects still apply after a lost duel; build the law strip and picker as mocked.
- **Decisions I made:**
  - Pandemonium is a fourth world in House Rules and in the default pool, so the default worlds key changes; saved settings keep their own worlds.
  - The extra draw's id is hidden from the opponent; the Chaos die text stays public as before.
  - Placement: the move is previewed on the board, placement squares get the gold diamond, a ghost pawn follows the pointer, and an ask prompt with Back sits above the hand. Online effect notices are toasts.
  - CPU (below): `ending()` skips cards that cannot add a move (laws already in force, and cards that only make a normal move); one `Set` per laws array; under Pandemonium the server commit runs only the no-card scan and each alarm checks one card (`LAW_CHUNK = 1`).
  - Harness: the integration test's joiner now gets its own loopback address (the added CPU games spent 127.0.0.1's upgrade limit).
- **CPU, worst case under laws:** a seeded search found a mate with 9 laws (every law-able card not in White's 18-card hand; with all 23 the hand cards are laws already and get skipped, which is cheaper). Node, unchunked `ending()`: about 7 ms before the skip and law-set changes, 15 ms on the worst board found with all laws before the skip. wrangler dev (int case 17, after 16 cases, 5 games): mating move rules 8/2/5/5/2 ms, alarm chunks max 8/8/5/5/5 ms; worst invocation 8 ms rules, 9 ms with storage, against the 10 ms limit. Ordinary chunked case 16 in the same run: max 8 ms. The margin is thin; production must be checked with `wrangler tail`.
- **Lessons:**
  - Laws make every scan dearer for both sides (they are move sources for `threat()` too), so CPU must be measured on a law position, not only on a full hand.
  - Cards that only make a normal move never change "is there a legal move"; skipping them in `ending()` is exact (an equivalence test against the naive scan covers 1000+ positions).
  - Screen audits hard-code catalogue counts (tiles, rarity chips, Not allowed group, world toggles); update them with every new card or world.
- **Checks at commit:** engine 61, server 86, int 19 cases, smoke and reduced 18 each (flow 248, online-flow 130), title 168, table 120, hand 304, moments 304, collection 79, online 3056. In the back-to-back full run, moments failed once with 5 exposed hand-face frames during the reduced-motion duel; it passed alone twice right after. A timing flake under load, not a stage 2 change; watch it.
- **Not checked:** dark mode (the table has one theme), real phones, Safari and Firefox, production CPU.
- **Deploy (user's yes):** pushed c74b9cd first; Vercel served the new `game.js`. Another session was already editing `game.js` in the shared folder, so the server was deployed from a clean `git archive` of c74b9cd (engine regenerated there: `83a937ef`, node_modules linked). `wrangler deploy` gave version 29a2dcc4-4cbe-44bb-84dc-3e85f8970820. Production check from Node with Origin https://chaosmate.vercel.app: hash `83a937ef` gets `welcome`, the stage 1 hash gets `error outdated` and close 4001. Production CPU (`wrangler tail` during a Pandemonium mate) still to do.

## Time control: Standard and Classic (built and deployed 2026-12-11)
Design: `docs/design/time-control.md` (section 10 has the build notes); approved mockup `docs/review/time-control-mockup.html` (variant A). Built in the main session (user: no workflow).
- **What it is:** setup first picks **Standard** (the new default: a fixed budget per move, 15/30/45/60/90 s, default 30; cards per game 6/10/15/20/25, default 15) or **Classic** (Bullet/Blitz/Rapid, unchanged). The Table rules preset stored as `Standard` now shows as **Full Table**.
- **User decisions:** a spent budget plays a random legal move (engine `randomMove`; promotion = queen, Drummer Boy places at random); Standard is customizable with 15 cards default; Full Table rename; duels keep today's timing (the fighter replaces them in stage 4).
- **Decisions I made:** Pocket Watch adds 5 s to the next budget only; deck quotas come from the size (Bullet row up to 6, Blitz up to 10, Rapid above, scaled by size/18 past 18) and drafts are keyed `Deck<n>`, so Classic drafts are untouched; a create request with no `clock` is Classic (old clients then get "outdated" at hello, not "bad settings"); online, a fallen Standard flag is played at the flag time by due-time processing, reusing the move and duel-pick paths; online duel picks get a fresh budget and the defender's own next budget is restored after the duel; low-time style in Standard only for the running seat's last 10 s; an online timeout shows a toast.
- **Checks (all pass):** engine 65, smoke 18 (and reduced; flow 281, online-flow 131), title 173, table 120, hand 304, moments 304, collection 80, server `npm test` 92, `test:int` 20 (new: a Standard timeout by alarm under wrangler dev), online e2e 3172. Int CPU case: worst chunked invocation 3 ms vs 12 ms unchunked.
- **Not tested:** an online Standard game end to end in the browser (the e2e scenarios use Classic Blitz decks; the Standard path is covered by unit, parity and integration tests), real phones, Safari/Firefox.
- **Lessons:** the working tree mixes CRLF and LF files (game.js, session.js, match.js, setup.js, table.js are CRLF); edit with a script that keeps each file's endings (a `grep -c $'\r'` check in Git Bash reported 0 for CRLF files, so check in Node). The browser pane caches scripts from `python -m http.server`: refetch them with `fetch(url, {cache: 'reload'})` before reloading. `nextAlarm` can be the 30 s liveness tick, not the flag, so tests compute the flag time from `since + clocks[running]`.
- **Deploy (user's yes):** pushed 812e9bf first; Vercel then served hash `78c14f40` (matched locally). `wrangler deploy` (4.172.1) gave version 66fd411c-545b-4be9-bca0-677291a023b3. Production check from Node (Origin https://chaosmate.vercel.app): a Standard room (30 s, 15 cards) was created and the new hash got `welcome`; the stage 2 hash got `error outdated`. Not checked in production: a timeout move by alarm, CPU via `wrangler tail`.

## Open / next
- Portrait (390×844) still has empty space between the bottom bar and the hand; landscape is the recommended phone layout.
- Not tested: real iOS/Android devices, Safari, Firefox, screen readers.
- Next: M3 stage 4 (fighter) from `docs/design/chaos-engine.md`, in a fresh session; stage 3 FX is done (see its section). Then Solo and tutorial. Redeploy the server with `cd server && npx wrangler deploy` after server changes (logged in as the user). Vercel already deploys the static site from `main`. Chaos ideas under discussion: `docs/ideas/chaos.md` (another session).
- Token review due (milestone 3+): not yet done; no token totals available in this session.
- Future (user, 2026-12-11): a real Settings screen; today sound lives in the match Menu and the title speaker.

## Table rules redesign: stage 0 (approved 2026-12-11; not built)
Design: `docs/design/table-rules.md`; mockup `docs/review/table-rules-mockup.html` (serve over http). Presets become **Full Table** (stored `Standard`), **Chaos** (a world chosen or Random is in force from move 1, announced at the start; world cards leave the decks) and **Unhinged** (move cards plus Ashen Foal become laws for both sides for the whole game; one law per piece slot, equal or higher rarity replaces). Built on stage 2's `s.laws`.
- **User decisions:** T1-T4 in the design's section 8 (law cards, slots with the newest winning ties, worlds out of Chaos decks, world chips with a die icon on Random).
- **Decisions I made:** Pandemonium leaves the Unhinged pool; Pocket Watch is not a law; Ashen Foal takes the knight slot; Trapdoor and Understudy share an "any piece" slot; old Quiet Table / House Rules drafts are copied to an empty Full Table key, never deleted; Random is the default world.
- **Build waits** for M3 stage 2 and the time-control build on `main` (same files: `game.js`, `settings.js`, `decks.js`, `setup.js`). Engine hash changes: push first, then `wrangler deploy` with the user's yes.

## Table rules redesign: built (2026-12-11)
Design `docs/design/table-rules.md` (section 10 has the build notes), mockup `docs/review/table-rules-mockup.html` (variant A). Main session, no workflow (user's choice).
- **What it is:** Table rules are **Full Table** (stored `Standard`), **Chaos** (a world, picked or Random, rules from move 1 and is announced with the world banner, "This game's world"; world cards leave the decks) and **Unhinged** (move cards plus Ashen Foal become laws for both sides for the whole game, one per piece slot, equal or higher rarity replaces; Pandemonium leaves the pool). Old Quiet Table / House Rules settings open as Full Table; their drafts are copied to empty Full Table keys (never deleted).
- **Design re-check against main:** no rule changes. Doc corrections: a Quiet Table draft of 11+ cards can exceed the Full Table Normal/Rare quotas, so its copy is cut at the first card over a quota; quotas apply the preset rules after the size scaling; `decks.js` also runs on the server, so the key and the copy read no settings worlds.
- **Decisions I made:** Random draws again every match, rematches included (server draws online); in Pass & Play White's clock runs during the opening banner (skippable); a card that only plays once under Unhinged gets no curtain line; the law note appears in touch inspect only (a mouse click arms the card); How to play unchanged; the online e2e "duel" scenario now runs Unhinged and the phone scenario a Chaos Random room.
- **Checks (all pass):** engine 79, server `npm test` 95, `test:int` 20 cases, smoke and reduced 18 each (flow 322, online-flow 133), title 183, table 140, hand 304, moments 304, collection 81, online e2e 3110 (was 3172: the phone scenario's frames changed). Int CPU, fresh servers: worst chunked invocation 3 ms vs 11 ms unchunked.
- **Not tested:** an Unhinged CPU worst case (7 laws; Pandemonium's 23-law case was measured and is heavier), real phones, Safari/Firefox, production CPU.
- **Deploy (user's yes):** pushed 80b5c8a first; Vercel then served the new `game.js`. `wrangler deploy` (4.172.1) from the clean tree at 80b5c8a, engine `8c1e2096`, gave version 839d0395-e1cf-4157-a6ab-ddd4deb7fd87. Production check from Node (Origin https://chaosmate.vercel.app): a Chaos/Random and an Unhinged Standard room were created (201); the new hash got `welcome`, the time-control hash `78c14f40` got `error outdated` and close 4001; an old House Rules create got 400 `bad_settings`. Not checked in production: a full Chaos or Unhinged game, CPU via `wrangler tail`.

## Chaos world activation: numbered worlds and replacement (built and deployed 2026-12-11)
Design `docs/design/chaos-activation.md` (section 8 has the build notes), mockup `docs/review/chaos-activation-mockup.html`. Main session, no workflow (user's choice); design and mockup approved as written.
- **What it is:** world cards are numbered in catalogue order (Trial by Combat 1, Crown Run 2, Claim the Throne 3, Pandemonium 4) and show the number as a die face on the card band and the Dormant seal. After each move, at the draw step, the mover rolls a d6 (one side per world past six) while their hand holds a dormant world card; the roller's dormant card with that number wakes for both players and for later copies (`s.woken`, replacing `s.awake`). A world card replaces the world in force (Pandemonium's laws end; Unhinged slot laws stay); the world in force cannot be played again. The Chaos table still has no world cards.
- **User decisions:** A1-A4 in the design's section 7 (roller's hand only, woken ids stay awake, same world blocked, an empty deck still rolls).
- **Decisions I made:** roll at the draw step (one place in `commit`; a Second Post draw never rolls on its own); catalogue-order numbers; die face in the band; a world card's own move follows its world (Crown Run over Trial by Combat makes a capture that does not duel); the `ending()` skip scans world cards under Pandemonium with laws (replacing it clears them; a stalemate test covers it); online rolls are toasts for both seats; the world banner adds "Replaces ..."; How to play step renamed "World cards and the die"; a woken card name is public in the privacy checks (flow, moments, online e2e, server leak audit); old rooms read a missing `woken` as none (no migration).
- **Checks (all pass):** engine 88, smoke and reduced 18 each (flow 333, online-flow 133), title 183, table 140, hand 305, moments 312, collection 81, server `npm test` 95, online e2e 3113 (run alone). `test:int` 20 cases: all pass in most runs, but case 18 (Pandemonium CPU worst case, wrangler dev) hit exactly 10.0 ms and failed 2 of 7 runs on this machine. Same test on the previous commit 468b56a, same session: 9/3/3 ms; this build's other runs: 4/8/6/9/8 ms. Nothing in this change adds work on that path (the debug board now leaves world cards dormant, so they are filtered before the scan), so I read it as the known thin margin under load, not a regression. Production CPU (`wrangler tail`) is still unmeasured.
- **Engine hash:** `2f69a6bf` (was `8c1e2096`). Deploy order: push, check Vercel serves the new `game.js`, then `cd server && npx wrangler deploy` with the user's yes.
- **Deploy (user's yes):** pushed 37532c9 first; Vercel then served hash `2f69a6bf` (matched locally). `wrangler deploy` (4.172.1) from the clean tree at 37532c9 gave version 90d142b8-8163-4d87-bc62-1535e231b2e2. Production check from Node (Origin https://chaosmate.vercel.app): a Standard room was created (201); hash `2f69a6bf` got `welcome`, the table-rules hash `8c1e2096` got `error outdated`. Not checked in production: a game with a world die roll or a replacement, CPU via `wrangler tail`.
- **Not tested:** real phones, Safari/Firefox, a full online game with a world replacement in the browser (covered by engine, flow and server tests), a die past six sides (not reachable with four worlds; the face falls back to a numeral).
- **Follow-up found (not fixed, older than this change):** online, the opponent's Second Post extra draw toasts "No card left to draw", because the redacted id is null (`moments.js` effectText).

## M3 stage 3: FX (built 2026-12-11; no server deploy needed)
Plan `docs/review/fx-plan.md`, mockup `docs/review/fx-mockup.html` (serve over http), both approved by the user. Main session, no workflow (user's choice); one sonnet medium reviewer.
- **What it is:** `app/core/fx.js` (`CM.fx`) plays visuals for moves, captures, check, promotion, card casts by rarity (Normal ring; Rare/Epic trail and comet; Mythic/Legendary rim glow, board wave, jolt), every card effect, worlds (table vignette, double sweep, objective glow, jolt), new laws (row sweep), duel results and checkmate. `app/core/sound.js` (`CM.sound`) synthesizes every sound with WebAudio. `app/styles/fx.css`, `--fx-*` tokens. Overlays: `.fx` inside the board, `.fx-table` fixed (z 35). Never changes state or delays settle().
- **User decisions:** Wild look; sound in the match Menu (Off/Low/Medium/High, gliding group) plus a title speaker mute button, a Settings screen later; sound on at Medium by default.
- **Decisions I made:** the sound level is stored in `localStorage['cm.sound']`, not `CM.settings` (an online join swaps settings for the room's); fx and sound are off under automation (`navigator.webdriver`, true in the audit Chrome) unless `CM.fx.enable(true)`, so old audits are unchanged; the fx audit is its own file `tests/audit/fx.cjs`; fx run in a microtask after the bus emit (rAF was throttled to ~700 ms in the browser pane); the layer clears on `cover` (curtain fully up), not on `handoff`, so long effects finish; online restore emits of `over`/`duel` right after `start` stay silent; an extra draw from an empty deck shows nothing; the curtain die tumble cues the roll/wake sound (online, the `draw` event does).
- **Privacy:** an extra draw flies as a card back with one sound; duel picks are silent (only round results sound); effects hang on public events only.
- **Checks (all pass):** engine 88, smoke and reduced 18 each (flow 333, online-flow 133), title 183, table 140, hand 305, moments 312, collection 81, fx 34 (new; Legendary capture and world played: worst main-thread work 0 ms), server `npm test` 95, `test:int` 20 cases (CPU 3 vs 12 ms), online e2e 3113 (alone). Review fixes (reduced-motion capture veil had no parent; restore emits; empty-deck draw) were re-checked with the fx audit.
- **Not tested:** how the sounds sound (no listening possible here), real phones, Safari/Firefox, an online game with fx on in the browser (online e2e runs with fx off).
- **Lessons:** engine empty squares are '' not null (a null crashes `legal()`); `Object.assign(el.style, {'--c': ...})` does not set custom properties, use `setProperty`; in the browser pane timers and rAF are throttled, so hold `CM.session.settle` to inspect an effect.
