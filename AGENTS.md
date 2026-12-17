# Chaosmate

Read `docs/status.md` for the current milestone, the approved design, and the relevant checks. Build for two friends sharing one board first. Room codes, Solo, and the tutorial follow local playtesting.

## Release

- Default to a local, verified commit at the end of a stage. Push feature branches and use a pull request to update protected `main`. GitHub requires the branch to be up to date and the **Engine and strict i18n** check to pass. Merging into `main` triggers Vercel production and requires approval. Ask before Vercel login, linking, or deployment.
- Changes to `game.js` or `app/core/decks.js` can change the Online engine hash. Run `npm --prefix server test` to regenerate and test the Worker engine, then run `npm --prefix server run test:int` for Online engine changes. Release the site and matching Worker together when the hash changes. Verify that the deployed site can reach the Online lobby with that engine.
- Keep prior working-tree edits separate. Carry the current state and reasons for decisions in `docs/status.md` at each handoff.

## Rules and verification

- Keep card wording consistent with legal moves. Test ordinary chess and each victory condition affected by a change.
- Keep game rules, replay, sync, and file formats under high-effort ownership. Delegate routine UI, FX, card text, tests, and docs in narrow scopes when the user opts in. Use a verified browser-capable collaborator for playtests or visual review if one is available. Otherwise run the checks in the main session and report any checks that still need a real device or separate reviewer.
- Update Traditional Chinese strings through `node tools/i18n-sheet.mjs import <file>`. For language changes, run `node tests/audit/i18n.cjs --strict` and `node tests/audit/i18n-dom.cjs`, along with the relevant existing audits.
- For a bug fix, reproduce the bug and verify the intended behavior with a focused check. For an approved rules or card change, update test expectations that encode the old behavior in the same PR and cover the new behavior. Investigate unrelated failures as possible regressions and preserve the required checks.
- When adding or removing cards, check catalogue totals and fixtures in the engine, Collection, and i18n audits. Verify card text and help in both languages, legal moves and king safety, and any affected copy limits, rarity quotas, or preset restrictions. Run the relevant Setup, Solo, and Online regressions when the change affects those modes.

## Milestone context and token review

- When visible context reaches about 250k, continue to a committed boundary, record the state and reasons in `docs/status.md`, and start a fresh session. Keep the current fix intact.
- Review token use after milestones 4 and 7. For archived Claude sessions, use `node docs/review/token-review-script.js <projects folder> <out.json>` with `~/.claude/projects/C--Users-harvy-Downloads-AIproj-Chaosmate`. Verify the available Codex records before analyzing its costs or comparing totals across tools.
