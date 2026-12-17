<div align="center">

# Chaosmate

**Chess, with a wild card.**

Build a deck, draw cards as you play, and use them to change what your pieces can do. Some cards change how the whole board plays.

[**Play Chaosmate**](https://chaosmate.vercel.app) · [Ways to play](#ways-to-play) · [Contribute](#contribute)

</div>

![A Chaosmate match showing the chessboard, player clocks, and cards in hand](docs/readme-gameplay.png)

## Ways to play

| Mode | How it works |
| --- | --- |
| **Pass & Play** | Two people share one device. The game hides private cards while the device changes hands. |
| **Solo** | Play against the computer on Easy or Normal as White, Black, or a random side. |
| **Online** | Create a room and send its code to a friend. |

New to the game? Open **How to play → Start tutorial** for three interactive steps. To build or trade a deck, open **Collection → Share deck**. Deck codes work in English and Traditional Chinese and preserve the order and copies of your cards.

## Run locally

Open `index.html` in a modern browser to play offline. The frontend needs no install or build step.

For a local HTTP copy, run this from the repository root and visit [localhost:8000](http://localhost:8000/).

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

To test Online locally, keep the HTTP server running and start the Worker in a second terminal. This uses Wrangler's local development environment on port 8787.

```powershell
npm --prefix server ci
npm --prefix server run dev
```

## Contribute

Bug reports, rules feedback, translations, and small fixes are welcome. For a bug, include the mode, browser or device, what you expected, and what happened. For a larger gameplay or UI change, open an issue first so the design can be discussed before implementation. [Open an issue](https://github.com/HarvyLiu/chaosmate/issues).

Fork the repository and open a focused pull request with a summary and the checks you ran. Call out new dependencies, external network requests, and changes to scripts or deployment so the maintainer can review them explicitly. Use the private reporting instructions for vulnerabilities. [Contribution guide](CONTRIBUTING.md) · [Security policy](SECURITY.md)

### Development checks

Use Node.js 22 or newer. Browser audits use the project's Chrome DevTools harness. Set `CHROME` to your Chrome executable if it is installed somewhere other than the harness's default Windows path.

```powershell
node --test tests/engine.cjs tests/fighter.cjs tests/solo.cjs
node tests/audit/smoke.cjs
node tests/audit/smoke.cjs --reduced
node tests/audit/i18n.cjs --strict
node tests/audit/i18n-dom.cjs
npm --prefix server test
```

See the [contribution guide](CONTRIBUTING.md#choose-checks-for-your-change) for focused audits and the [project status](docs/status.md) for the latest release and development handoff.

Made by [HarvyLiu](https://github.com/HarvyLiu).
