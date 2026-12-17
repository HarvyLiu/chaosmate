# Contributing to Chaosmate

Start with the [README](README.md) to play or run the game locally. Ideas, bug reports, and small fixes are welcome.

## Pick a change

- **Bug report** — include the game mode, browser or device, and the steps that led to the problem. Include a card name or position when it matters. For Online issues, describe what each seat saw and redact room codes and tokens.
- **New feature or rules change** — discuss it in an issue first. Explain what it changes for players and how someone could test it. If a card changes, include its intended wording and legal moves.
- **Translation or documentation** — keep game terms consistent with the existing UI. Update Traditional Chinese through `node tools/i18n-sheet.mjs import <file>`. Keep placeholders and card references intact.
- **Security issue** — use the private path in [SECURITY.md](SECURITY.md).

## Open a pull request

1. Fork the repo and work on a branch. Keep the PR focused on one change.
2. Explain the player-facing behavior and why it changes. Include the checks you ran and anything you could not verify. For UI changes, include a screenshot around 390 px wide where relevant.
3. Flag new or updated dependencies, install scripts, generated bundles, network destinations, permissions, and CI or deployment changes. Explain why they are needed and identify their source. Include only code and assets you have permission to contribute. Keep credentials, personal data, and files unrelated to the change out of the PR.
4. Wait for maintainer review before merging. A merge to `main` can deploy the public site, and an Online engine change may require a matching Worker release.

Maintainers review the diff before running code or approving deployment previews from forks. Contributor tests use isolated environments with minimal permissions. Keep production credentials and deployment permissions out of jobs that run contributor code.

## Choose checks for your change

| Change | Checks |
| --- | --- |
| Rules, cards, fighter, or Solo | `node --test tests/engine.cjs tests/fighter.cjs tests/solo.cjs`. Cover the affected legal moves and victory conditions. |
| Title, Setup, Collection, or deck sharing | `node tests/audit/title.cjs` and the focused Collection or deck-sharing audit when relevant. |
| English or Traditional Chinese | `node tests/audit/i18n.cjs --strict` and `node tests/audit/i18n-dom.cjs`. |
| Online server or shared engine | `npm --prefix server test` and `npm --prefix server run test:int`. The room integration suite uses a local Worker. |

Run `node tests/audit/smoke.cjs` for changes that affect starting or playing a match. The [README](README.md#development-checks) lists the main commands and local requirements.
