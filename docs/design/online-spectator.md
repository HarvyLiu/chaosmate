# Online spectator mode

The approved Online flow offers **Watch by code** and **Watch a random match**. Both open a read-only table. Spectators can follow the board, clocks, move history, and played cards. Both players keep their hands, upcoming draws, hidden traps, and sealed duel picks private.

The creator chooses **Off** by default, **By code** to share view access through the existing room code once play starts, or **Public** to include the match in random discovery. The room code stays out of randomly discovered matches. When no public match is active, the random entry explains that none are available.

## Watch by code

The first build adds Off and By code to the creator's lobby. The choice locks when the first game starts and carries into rematches. The Watch entry uses the existing code field and opens a separate WebSocket with a spectator role. The room checks its own visibility on every new spectator connection. Pre-existing rooms, pre-match rooms, and rooms with watching disabled all return the same unavailable message. Completed games can still be viewed by code while the room remains open.

The Worker sends a public projection from authoritative state. The spectator connection never creates or modifies a seat or participates in the player reconnect grace period. The application keeps only the watch destination in tab storage so refresh restores the public history and current board. The table keeps White's army at the bottom and uses the existing move list and played-card view. During a duel, the board stays available and the clocks follow the chooser.

Checks cover the creator's lobby settings, rejection before play and with Off, server redaction, the separate connection role, live board and clock updates, public card history, refresh, and normal player actions after a spectator leaves. The mobile review uses the existing felt components at 390 px.

## Random discovery gate

Review the Watch by code build before starting Public visibility and random discovery. At that stage verify eligibility when the room starts and ends, authoritative rechecks at selection and connection, and cleanup or recovery if a discovery entry goes stale. A random spectator must receive neither the join code nor a player credential.
