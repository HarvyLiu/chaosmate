# Moonlit Kingdom milestone

27 illustrated cards, original title scene, collection binder with per-rank quotas, individual clocks and capture scores. Borrow reverses army control for two plies; Treaty reverses it permanently. Hands, points and clocks belong to players. Six scoped agents including independent review. Review found wrong winner on a mating Treaty move; fixed and added a browser regression. Mobile clocks now stay visible while scrolling. Git initialized on main after the initial playtest; no remote or Vercel link yet. Next: user playtest, then GitHub repository selection and Vercel Git import with approval.

## Historical first build

Static browser game: `index.html`, `game.js` (rules), `ui.js` (lobby, match and deck editor), `style.css`, original `cover.svg`. Launch and browser checks: see README. Folder started empty and is not a Git repository. No remote or deployment configured.

## Decisions made
- No framework/build step for the same-device milestone: double-click the title page to play. Custom decks persist locally; in-progress matches do not.
- Bullet/Blitz/Rapid use 6/10/18 cards. Long format awaits enough distinct cards for a 30-card Quiet Table deck.
- Three Chaos worlds: tactical Trial by Combat, Crown Run and Claim the Throne. For duels both possible outcomes must leave the mover's king safe. King captures use normal chess. Tied gestures drain both stamina and defender wins a double knockout. Clocks pause during private handoffs and duels.
- Formatted playtest includes checkmate, stalemate, promotion, castling, en passant, time and resignation. Repetition and move-count draws, ranged health combat, buffable duel points, network rooms, Solo and tutorial are outstanding.
- Node.js LTS and Vercel CLI installed and version-checked with user permission. Ask before login/link/deploy.

## Next
Obtain feedback on the local match before starting a new milestone. Prioritize hand privacy, duel pacing and clarity of the changing objective. Use a fresh session for multiplayer architecture. No token usage totals were available in this session.
