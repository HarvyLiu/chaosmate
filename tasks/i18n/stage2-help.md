# i18n stage 2 brief: group help

Read first: `tasks/i18n/stage2-common.md` (the shared rules; follow them exactly), `app/i18n/i18n.js` and `app/i18n/en.js`.

- **Files you may edit:** `app/ui/card-help.js`, and your fragment `app/i18n/en-help.js`. Nothing else.
- **Key namespaces:** help., kind. (kind.* exists in en.js)
- **Audits that must pass, with these counts:** node tests/audit/help.cjs (354), node tests/audit/hand.cjs (306); plus `node tests/audit/i18n.cjs`.
- **Done:** `node tasks/i18n/count.js --list <file>` shows nothing for each of your files (lines marked `i18n-ok` and White/Black data are skipped by the audit's scan, not by --list: list them in your report), English output unchanged.

Other writers edit other files at the same time. If an audit fails in a file you do not own, rerun it once a few minutes later; if it still fails, report it with the failing line instead of fixing it.

## Notes for this group
- About 396 literals: 44 why lines, 89 fine-print rows, 135 demo captions, kind labels, panel labels. Key them by card id: help.<id>.why, help.<id>.fine.<n>.label / .text, help.<id>.say.<n> (demo captions). Keep the demo data shape (steps with {say}) but make say hold a key or resolve it through CM.t when the caption is shown, not at load.
- tests/audit/help.cjs runs CM.cardHelp.simulate in a Node vm (game.js, app/i18n/i18n.js, en.js, the en-*.js fragments, card-help.js) and checks captions <= 90 characters, so simulate must still return the English captions (resolve via CM.t). Nothing may touch the DOM at load.
- A demo step {result: true} shows the engine ending() text: render it with CM.i18n.parseResult and the result.* keys (see describe() in app/screens/moments.js), not the raw English.
- Kinds stay English data in KINDS and data[id].kind (help.cjs checks them); show them with CM.t('kind.' + k).
- The PIECE map (lowercase nouns) becomes CM.pieceName(letter); never lowercase a translated string.
- The panel shows the card name, rank and rule already through CM.cardName/CM.rankName/CM.cardText (stage 1).
