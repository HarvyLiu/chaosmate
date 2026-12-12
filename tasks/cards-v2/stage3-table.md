# Cards v2 stage 3: table brief (status badges, pick phase kinds, effect copy and FX)

Owner: one Sonnet medium agent. Read `AGENTS.md`, then `tasks/cards-v2/stage3-engine-facts.md` (what the engine gives you).
Skills: load `frontend-design:frontend-design` before UI work. Another agent works on the cards' plates, help and
collection at the same time (`card-art.js`, `card-help.js`, `card-help.css`, `collection*`, `help.cjs`,
`collection.cjs`, `hand.cjs`): do not touch those files.

## Files you may touch
`app/screens/table.js`, `app/styles/table.css`, `app/screens/moments.js`, `app/styles/moments.css`, `app/core/fx.js`,
`app/styles/fx.css`, `app/styles/tokens.css` (new colour tokens only), `tests/audit/table.cjs`, `tests/audit/moments.cjs`,
`tests/audit/fx.cjs`, `tests/flow.html` and `tests/online-flow.html` only if a hard-coded count breaks.

## Tasks
1. **Status badges on the table board, variant B** of the approved mockup `docs/review/status-badges-mockup.html` (user's
   choice): a coloured ring under the piece plus a small count chip on the bottom edge; a second status adds an outer
   ring and a second chip beside the first. **Except the snare**, which uses variant A's dashed square marker with its
   small pill (user). Copy colours, icons and sizes from the mockup into `table.css` (tokens in `tokens.css`); reuse the
   board's existing square/piece DOM (persistent DOM, FLIP motion): badges must glide with their piece, not pop.
   Numbers and urgency per the facts table. Badges must not hide the last-move tint, gold target diamond, selection or
   check glow. Phone (390 px) and compact landscape must stay readable. Give each badge an accessible name (e.g. the
   square's label gains "shielded, 2 turns").
2. **Snare visibility in Pass & Play:** a `trap` shows only while its `seat`'s hand is up (see facts). Online the server
   already filters; show what arrives.
3. **Pick phase kinds:** today `place` shows gold diamonds on the squares, a ghost pawn under the pointer and an ask
   prompt with Back above the hand. Keep that for `'place'`. For `'snare'`: the same diamonds, a ghost snare marker
   instead of the pawn, prompt "Hide your snare in your half". For `'convert'`: the diamonds on the enemy neighbours, no
   ghost, prompt "Love Potion: pick a piece to win". Back works for all.
4. **Effect copy** (`moments.js` `effectText`, the curtain/toast lines; keep the existing voice, e.g. "Changeling: e3 and h2
   traded places"): trap "Snare: hidden on a3" (owner only; never show the square to the other seat; in Pass & Play the
   curtain line for the other seat must not name it, so say nothing for a trap there), spring sprung "Snare on a3:
   the knight is gone", cleared "The king cleared a snare on a3", held: owner only "Your snare on a3 held", die
   "Plague: the pawn on d4 died", convert "Love Potion: the knight on e5 joins White", defect "Love Potion: the queen
   defects with 2 followers", grow "Ugly Duckling: the pawn on c6 grew into a rook". Use piece names, not letters.
   Online notices are toasts as today.
5. **FX** (`fx.js` `onEffect`, existing vocabulary only, no new component kind): a ring or flash on the square for
   spring, die (green tint), convert and defect (pink), grow (gold). Silent on `trap` for the other seat (privacy: in
   Pass & Play fx run during the mover's turn, before the curtain, so a trap ring on the board is fine only while the
   owner's hand is up; when unsure, show nothing for trap).
6. **Audits:** add table checks: badges render for each kind from a seeded state (use the test hooks the table audit
   already uses to set `M.s`), the count chip text, two statuses on one piece, the trap shown only to its seat in Pass &
   Play, the pick phase prompt per kind. Moments: effect lines for each new kind, and a privacy check that the other
   seat's curtain never names a trap square. Fix any hard-coded catalogue count (43 cards, 7 ranks) in your files.

## Rules
- Files mix CRLF and LF: keep each file's endings (Edit tool or Node, never `sed -i`). Write non-ASCII in JS strings as
  `\u` escapes; grep your changed files for non-ASCII and U+FFFD before reporting.
- No look beyond the approved mockup; ask the main session (report) before adding any other new element.
- Checkpoint at about 50 turns: write notes to `tasks/cards-v2/stage3-table-notes.md` and report.
- Never git stash, reset, commit or switch branches; other agents share this folder. Stop any server you start.

## Checks to pass (repo root)
`node tests/audit/table.cjs`, `node tests/audit/moments.cjs`, `node tests/audit/fx.cjs`, `node tests/audit/smoke.cjs` and
`node tests/audit/smoke.cjs --reduced`. Do NOT run `tests/audit/online.cjs`. One screenshot of the table with several
badges at 1280 px and one at 390 px (scale 0.5) into your notes file's folder, to show the main session.

## Report (short)
Files changed, check counts, screenshots' paths, anything not checked, any engine output that surprised you.
