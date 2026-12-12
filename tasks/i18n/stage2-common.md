# i18n stage 2: move English into the string table (shared rules for every writer)

Design: `docs/design/i18n.md` (sections 1.2, 1.3, 2, 6). Stage 1 is committed: `app/i18n/i18n.js` (`CM.t`, nouns,
plurals, `CM.i18n.parseResult`), `app/i18n/en.js`, the toggle, `tests/audit/i18n.cjs`. Read `app/i18n/i18n.js` header
and `app/i18n/en.js` first (both short).

## Goal
Every string a player can see or hear (text, `aria-label`, `title`, `placeholder`, toasts, dialog titles and buttons)
in your files comes from `CM.t(key, vars)`. English output stays exactly as it is today (the existing audits check
it, with their current counts). Chinese comes in stage 3; you write no Chinese.

## Where your English goes
- Only into your own fragment file `app/i18n/en-<group>.js` (already created and loaded by index.html, tests/flow.html
  and the Node audits). Form: `CM.i18n.add('en', { 'ns.key': 'Text', ... });`. The main session merges the fragments
  into `en.js` after the batch. Do not edit `en.js`, `index.html` or any file not listed in your brief.
- Keys: dotted, lower camel segments, prefixed by your namespace (given in your brief): `table.menu.resume`,
  `moments.curtain.again`. Shared keys that already exist in `en.js` (seat, army, piece, result, net, lang, menu.language)
  and in other groups' namespaces may be used, never redefined.
- ASCII only in every JS file: non-ASCII as `\u` escapes (`\u00b7` for the middle dot, `\u2026`, `\u2014`). Never type
  non-ASCII through the shell or the Write tool: the Write tool has turned `\u` escapes into raw characters before.
  After writing, run `node tests/audit/i18n.cjs`; it fails on non-ASCII in i18n files.

## Rules for templates
1. **Whole sentences.** Never build a sentence from fragments in code (`a + ' and ' + b`, `[x, y].join(', ')` of words,
   `${verb} the ${noun}`). Make one template per case (`fuse.both`, `fuse.knight`, `fuse.none`). Joining whole items
   in a list (chips, rows) is fine.
2. **Named placeholders** `{sq}`, `{n}`. A var whose name ends in `Piece`, `PieceLabel`, `Card`, `Seat` or `Army` holds an
   id (`'n'`, `'lance'`, `'White'`) and `CM.t` renders the noun: `CM.t('x', {lostPiece: 'n'})` \u2192 "knight".
   `{card:retreat}` in a template names a card by id.
3. **Plurals**: `key.one` and `key.other`, called as `CM.t('key', {n})`. Remove `plural()`/`turnWord`-style helpers.
4. **No case games on translated text.** No `.toLowerCase()`, `.toUpperCase()`, `cap()` or `charAt(0).toUpperCase()` on
   anything that came from `CM.t`. If English needs both "Knight" and "knight", use `CM.pieceLabel` / `CM.pieceName` or
   two keys.
5. **Data stays English.** Seats, armies, results, card ids, presets, formats and events are data: compare and store them
   as they are; only display goes through `CM.seatName`, `CM.armyName`, `CM.cardName`, `CM.t`. Never compare displayed
   text to decide logic (e.g. `kicker === 'World in play'`): keep a state flag.
6. **Render time, not load time.** No `CM.t` at module load into a constant. Tables built at load (menus, HOW steps,
   labels maps) hold keys, and `CM.t` runs when the DOM is built, so a language switch shows the new language.
7. **Live switch** (design section 2): title, setup and collection are rebuilt by the shell on bus `lang`; the table
   runs its text pass (`format objective laws movesList bars counts status paint`) and the hand rebuilds. Text that a
   screen writes once at mount and never again must be refreshed on bus `lang` (table) or is fine (rebuilt screens).
8. **Not shown to players** (console messages, error `message` fields in `app/core/online.js`, data strings): leave
   them; if the static scan counts one, add `// i18n-ok: <why>` on that line. Use the marker sparingly; the reviewer
   checks each.
9. Card names and rules: always `CM.cardName(id)` / `CM.cardText(id)`; rank names `CM.rankName(n)`. Never `cards[id][1]`.
10. Do not change `game.js`, `app/core/decks.js` (the server embeds it word for word), `app/core/session.js`, or
    `server/`. If one of them produces text a player sees, translate it at the place that displays it.

## Edits
Use Edit or a node script; never `sed -i`. Keep each file's line endings (several app files are CRLF, some LF).

## Checks (all must pass before you report)
- `node tests/audit/i18n.cjs`; then `node tasks/i18n/count.js --list <file>` for each of your files shows nothing,
  except lines marked `i18n-ok` (the audit's scan skips those, and `'White'`/`'Black'` data).
- Never run `node tests/audit/i18n.cjs --baseline` (it rewrites `tasks/i18n/baseline.json`); the main session does.
- The audits named in your brief, with the counts given there. English text must be unchanged.
- `git diff --stat` shows only your files.
Run each browser audit on its own (they start Chrome). If one fails, read its failing line, fix, rerun only it.

## Report (short)
What changed per file, the key count in your fragment, check results with counts, any `i18n-ok` lines and why, anything
you could not convert (file:line, reason). Checkpoint at about 50 turns: write notes to
`tasks/i18n/notes-<group>.md` and report; the owner decides whether to continue.
