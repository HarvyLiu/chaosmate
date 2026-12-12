# i18n stage 2 brief: group collection

Read first: `tasks/i18n/stage2-common.md` (the shared rules; follow them exactly), `app/i18n/i18n.js` and `app/i18n/en.js`.

- **Files you may edit:** `app/screens/collection.js`, `app/screens/setup.js`, `app/core/settings.js`, and your fragment `app/i18n/en-collection.js`. Nothing else.
- **Key namespaces:** collection., setup., settings.
- **Audits that must pass, with these counts:** node tests/audit/collection.cjs (102), node tests/audit/smoke.cjs (18, flow 346, online-flow 133), node tests/audit/table.cjs (209), node tests/audit/title.cjs (183); plus `node tests/audit/i18n.cjs`.
- **Done:** `node tasks/i18n/count.js --list <file>` shows nothing for each of your files (lines marked `i18n-ok` and White/Black data are skipped by the audit's scan, not by --list: list them in your report), English output unchanged.

Other writers edit other files at the same time. If an audit fails in a file you do not own, rerun it once a few minutes later; if it still fails, report it with the failing line instead of fixing it.

## Notes for this group
- settings.js: label(v) ("Standard \u00b7 30 s a move", "Blitz \u00b7 3 + 2") and presetName (Full Table) become CM.t templates evaluated when called. Formats and presets stay English data (Bullet/Blitz/Rapid, Standard/Chaos/Unhinged); show them through settings.* keys. settings.js loads before i18n.js: call CM.t only inside functions.
- collection.js (~47): deck builder labels, filters, empty-state text ("No Epic Hand cards." built from parts at ~line 216-218: make whole templates or a template with {rank} {kind} {piece} vars that reads naturally; the piece list PIECES with 'Any piece' becomes CM.pieceLabel / piece.*.label), rank row aria-labels, Add {card} aria-label, deck names, reasons from app/core/decks.js (you may not edit decks.js: map its English reason strings and preset deck names to keys where collection shows them, by id or by matching the known reason shape).
- Kind names: CM.t('kind.' + k) (keys exist in en.js). Search compares against CM.cardName/CM.cardText (stage 1), fine.
- setup.js (~24): time control, table rules (Full Table, Chaos, Unhinged descriptions), world picker ("Random"), deck rows, Start.
