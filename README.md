# Chaosmate

Open `index.html` in a modern browser for a same-device match. For consistent browser storage and to run the checks, serve this folder in PowerShell:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Visit http://127.0.0.1:8000/ (checks: `/tests/check.html`). Ctrl+C stops the server. No build step or external assets.

Choose Match Rules, optionally customize each player's deck, then Pass & Play → Deal the decks. Click a piece then a marked square. Draw after moving; arm a card before a later move. Each player gets a private handoff. Clock pauses during handoffs and tactical duels. The first successful Chaos die unlocks held Chaos cards for both players; the first one played sets the world's rules for the rest of the match.

Local playtest only. Online rooms, Solo, full arcade combat and the guided tutorial are future milestones.
