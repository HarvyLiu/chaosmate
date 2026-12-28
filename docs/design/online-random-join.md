# Join a random Online room

Approved for build. This entry seats a guest as Black in an existing Online room.

## Player flow

- Add **Join a random room** to Online Setup alongside the existing Online entries. Use the current lobby and its settings summary after seating. Offer the usual optional nickname with a note that the opponent can see it once both players share the lobby.
- Give the host an **Allow random opponents** control in the first waiting lobby, off by default. Explain that anyone searching with the same settings can take the open seat and that the opponent can see an existing nickname. The code remains usable. The control is independent of spectator visibility. Turning it off stops future random reservations. A completed reservation keeps its seat.
- Match canonical room settings exactly. Compare preset and, for Chaos, the selected world including Random. For Standard time control compare seconds per move and deck size. For Classic compare the format. Exact matching preserves the selected rules and clock, at the cost of a smaller pool.
- Open the existing lobby as Black and use the corresponding local deck draft. The guest can edit or complete it before submitting Ready. The existing server check validates each submission. Both connected players must have submitted valid decks to start.
- If there is no eligible match, show **No waiting rooms match your settings** with **Try again** and **Back to Setup**. Each press makes one bounded search. Automatic room creation, a persistent queue, and automatic Ready or game start are outside this design.

## Server behavior

- A room is eligible when it has opted in, the creator is connected, Black has no reservation, and the first match has yet to start. A room that predates this feature starts opted out.
- Keep a separate internal directory of short leases following the random spectator pattern. Store room references and canonical matching settings. Keep codes, names, decks, and credentials out of directory results and unsuccessful responses. A successful guest receives the usual private player response and connects through the existing player socket and resume flow.
- Publish and renew a lease while eligible. Retire it on opt-out, reservation, host disconnect, or expiry. The build must account for waiting rooms because the existing socket liveness sweep runs during play. A stale directory entry can never authorize admission. Use a fresh lease identity when a room becomes eligible again.
- Check protocol and engine compatibility before a random request can reserve a seat. Bound and rate-limit search separately from code guessing. An empty search does not spend the failed-code budget.
- Recheck room state, opt-in, lease identity and settings at the same Room operation that reserves Black. Both code and random requests use the existing reservation path. A losing search may try another candidate after a definite refusal. A reservation that never completes the socket hello clears after the existing 30 seconds. Cancellation uses the existing client attempt guard so a late reply cannot reopen the lobby.

## Build verification

- Worker tests and local integration cover opt-in and default-off rooms, matching and mismatched settings, supported formats, stale leases, host disconnect and return, opt-out, expiry, and protocol and engine mismatch.
- Race two random joins and a code-versus-random join. Verify that only one caller gets Black and a bounded search can try another eligible room. Verify release after a missed hello and after a guest leaves the first lobby. Cover search rate limits and empty search without charging code failures.
- Browser checks cover cancellation, empty results and retry, Black's deck and Ready, settings restoration after leaving, and existing code join and spectator regressions. Run the strict i18n and bilingual DOM audits and review the Online screens at 390 px in English and Traditional Chinese.
- Run the required Worker and project checks before the local build commit. Verify the engine hash and keep the release gate in AGENTS.md. Resume-token storage and rotation remain a separate issue.

## Build brief

Start in a fresh session from this approved design. Confirm the workflow before coding. Carry the Online Worker and client changes through the existing entry points, keep prior edits separate, and record the actual check results and next action in the project status.
