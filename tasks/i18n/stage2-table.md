# i18n stage 2 brief: group table

Read first: `tasks/i18n/stage2-common.md` (the shared rules; follow them exactly), `app/i18n/i18n.js` and `app/i18n/en.js`.

- **Files you may edit:** `app/screens/table.js`, `app/ui/hand.js`, `app/ui/card.js`, `app/core/shell.js`, and your fragment `app/i18n/en-table.js`. Nothing else.
- **Key namespaces:** table., hand., cardui. (card.js; card.* is taken by card names), shell.
- **Audits that must pass, with these counts:** node tests/audit/table.cjs (209), node tests/audit/hand.cjs (306), node tests/audit/smoke.cjs (18, flow 346, online-flow 133), node tests/audit/fx.cjs (50), node tests/audit/title.cjs (183); plus `node tests/audit/i18n.cjs`.
- **Done:** `node tasks/i18n/count.js --list <file>` shows nothing for each of your files (lines marked `i18n-ok` and White/Black data are skipped by the audit's scan, not by --list: list them in your report), English output unchanged.

Other writers edit other files at the same time. If an audit fails in a file you do not own, rerun it once a few minutes later; if it still fails, report it with the failing line instead of fixing it.

## Notes for this group
- table.js (~46): bars and tags ("plays Black army \u00b7 Banners/Treaty"), status chips, objective kicker/title/text, laws sheet, the moves list, toasts (Pickpocket, die roll), turnWord plural (line ~280), the result line `${r.headline}, ${r.detail}.` (make one template), aria-labels. Objective: el.obj.classList checks compare kicker text to 'World in play' / 'Game over': replace with a state variable.
- table.js: text written once in mount() (static labels in the built HTML) must also be refreshed in the on('lang') handler (already present: it calls format objective laws movesList bars counts status paint and resets st.lawKey). Add a labels pass there if needed.
- hand.js (~42): locked-card reasons, seals, armed, inspect dialog actions, aria-labels. Reasons from app/core/decks.js (e.g. `${ranks[r]} limit` at decks.js:60) are English data from a file you may not edit: map them where hand.js shows them, or check whether the shown text comes from hand.js itself.
- card.js: "World number {n}" aria-label. shell.js: dialog Close, fullscreen labels (3 literals).
- CM.settings.label() (time control line) is converted by the collection group; just keep calling it.
