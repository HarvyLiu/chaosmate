# Online spectator mode

The approved Online flow offers **Watch by code** and **Watch a random match**. Both open a read-only table. Spectators can follow the board, clocks, move history, and played cards. Both players keep their hands, upcoming draws, hidden traps, and sealed duel picks private.

The creator chooses **Off** by default, **By code** to share view access through the existing room code once play starts, or **Public** to include the match in random discovery. The room code stays out of randomly discovered matches. When no public match is active, the random entry explains that none are available.

## Watch by code

The first build adds Off and By code to the creator's lobby. The choice locks when the first game starts and carries into rematches. The Watch entry uses the existing code field and opens a separate WebSocket with a spectator role. The room checks its own visibility on every new spectator connection. Pre-existing rooms, pre-match rooms, and rooms with watching disabled all return the same unavailable message. Completed games can still be viewed by code while the room remains open.

The Worker sends a public projection from authoritative state. The spectator connection never creates or modifies a seat or participates in the player reconnect grace period. The application keeps only the watch destination in tab storage so refresh restores the public history and current board. The table keeps White's army at the bottom and uses the existing move list and played-card view. During a duel, the board stays available and the clocks follow the chooser.

Checks cover the creator's lobby settings, rejection before play and with Off, server redaction, the separate connection role, live board and clock updates, public card history, refresh, and normal player actions after a spectator leaves. The mobile review uses the existing felt components at 390 px.

## Public visibility and random discovery

The creator can select Public in the lobby. Public allows the existing code-based watch flow and makes the match eligible for the random button while the match is playing and at least one player is connected. An open random watch can display the final result. A refreshed tab can reopen its selected match while that match remains eligible. Code-based spectators can still reopen the completed table until the room closes.

The existing Gate binding hosts the discovery directory in a dedicated Durable Object instance. The Room publishes a two-minute lease for an opaque watch ID and renews it through the existing liveness alarm. It retires the ID when eligibility ends. Retirement records outlive pending lease renewals, and the directory sweeps expired leases and retirement records. When a player makes the room eligible again or a rematch begins, the Room issues a fresh ID.

The random socket samples directory entries and asks each selected Room to verify the ID and eligibility before opening a spectator connection. A Room can reject an expired match immediately even if its directory entry remains, and the Worker retires that entry when it gets the rejection. The tab stores the opaque ID for reconnect. Random viewers see the names White and Black. The request path, spectator frames, and tab storage omit the join code and player tokens.
