# Chaosmate

Read `docs/status.md` for the current milestone, the approved design, and the relevant checks. Build for two friends sharing one board first. Room codes, Solo, and the tutorial follow local playtesting.

## Release

- Default to a local, verified commit at the end of a stage. Ask before Vercel login, linking, or deployment. A push to `main` triggers the production site deployment and requires approval.
- Keep prior working-tree edits separate. Carry the current state and reasons for decisions in `docs/status.md` at each handoff.

## Rules and verification

- Keep card wording consistent with legal moves. Test ordinary chess and each victory condition affected by a change.
- Keep game rules, replay, sync, and file formats under high-effort ownership. Delegate routine UI, FX, card text, tests, and docs in narrow scopes when the user opts in. Use a verified browser-capable collaborator for playtests or visual review if one is available. Otherwise run the checks in the main session and report any checks that still need a real device or separate reviewer.
- Update Traditional Chinese strings through `node tools/i18n-sheet.mjs import <file>`. For language changes, run `node tests/audit/i18n.cjs --strict` and `node tests/audit/i18n-dom.cjs`, along with the relevant existing audits.

## Milestone context and token review

- When visible context reaches about 250k, continue to a committed boundary, record the state and reasons in `docs/status.md`, and start a fresh session. Keep the current fix intact.
- Review token use after milestones 4 and 7. For archived Claude sessions, use `node docs/review/token-review-script.js <projects folder> <out.json>` with `~/.claude/projects/C--Users-harvy-Downloads-AIproj-Chaosmate`. Verify the available Codex records before analyzing its costs or comparing totals across tools.
