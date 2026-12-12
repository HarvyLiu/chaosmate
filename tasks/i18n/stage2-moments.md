# i18n stage 2 brief: group moments

Read first: `tasks/i18n/stage2-common.md` (the shared rules; follow them exactly), `app/i18n/i18n.js` and `app/i18n/en.js`.

- **Files you may edit:** `app/screens/moments.js`, and your fragment `app/i18n/en-moments.js`. Nothing else.
- **Key namespaces:** moments.
- **Audits that must pass, with these counts:** node tests/audit/moments.cjs (369), node tests/audit/smoke.cjs (18, flow 346), node tests/audit/fx.cjs (50), node tests/audit/table.cjs (209); plus `node tests/audit/i18n.cjs`.
- **Done:** `node tasks/i18n/count.js --list <file>` shows nothing for each of your files (lines marked `i18n-ok` and White/Black data are skipped by the audit's scan, not by --list: list them in your report), English output unchanged.

Other writers edit other files at the same time. If an audit fails in a file you do not own, rerun it once a few minutes later; if it still fails, report it with the failing line instead of fixing it.

## Notes for this group
- About 212 literals: effect sentences (effectText), curtain lines, world banner, duel, promotion strip, game over, pause and online menus, confirm dialogs, how-to-play (HOW), reconnect and closed-room copy.
- Known joins to turn into whole templates: Here Be Dragons fuse line (around lines 90-93: "the knight on e4 and the bishop on c1 leave": fuse.both / fuse.knight / fuse.bishop / fuse.none), plural() helper, the PIECE map with .toLowerCase() (use CM.pieceName / CM.pieceLabel), "Captured a ..." / "Promoted to a ..." lines (one template each with a Piece var), the duel hp bar labels.
- describe() and the language row are already done (stage 1); keep describe's return shape (table.js and the audits use headline, detail, lead, winner, army).
- HOW is built at load: make it hold keys and call CM.t inside howToPlay().
- Seat names in sentences: `${CM.session.activeSeat()} to move` becomes CM.t('moments.menu.toMove', {moverSeat: CM.session.activeSeat()}).
- The menu fits at 844x390 with 1 px to spare: do not make menu text longer.
