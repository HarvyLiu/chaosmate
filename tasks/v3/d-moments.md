# Brief D: moments layer (handoff, reveal, chaos, duel, promotion, game over, pause, how to play)
Read `tasks/v3/common.md` first.
Files you own: `app/screens/moments.js` (`CM.layers.moments` + `CM.moments`), `app/styles/moments.css`, `tests/audit/moments.cjs`. Render into `#overlay` and via `CM.shell.dialog`.

## Handoff curtain (the user called v2's handoff abrupt — make it a smooth, deliberate beat)
- Starts 180 ms after bus `handoff` (the hand has dropped). An opaque felt curtain (subtle pattern, never transparent enough to read the hand area) rises from the bottom over 360 ms (enter easing), board stays behind it. Content fades in 120 ms after the curtain settles:
  - Kicker "Clocks paused".
  - Title "Pass to Black" (seat name), subtitle "You command the Black army" only when seat ≠ army.
  - What happened: the public move summary from `detail.move` (e.g. "White played e2 → e4 with Rain Boots").
  - If a card was drawn this turn: a face-down card animates from a small deck into a "drawn" slot (no face!). If a Chaos die was rolled: a die tumbles (≤ 900 ms, transform only) and lands on the rolled value with the result text; on a six, a coral burst and "Chaos awakens for both players".
  - Primary button "I'm Black — reveal" (focus it). Enter/Space works; Escape does nothing.
- On Reveal: call `CM.session.reveal()`, then the content fades and the curtain falls (exit easing, 320 ms), removed at the end. Clicks are ignored while animating.
- Privacy: no card faces or names from either hand anywhere while the curtain is up (the played card's name in the public summary is allowed).

## World change
On bus `world`: a banner sweeps across the middle of the board area: card name + new win condition, 1.6 s, tap/click/Escape to skip; under reduced motion a static banner with a dismiss button.

## Duel (Trial by Combat)
Full overlay: the two pieces (`chessman`) facing each other, stamina pips for each, three large choice buttons (Strike / Guard / Feint) with their rule ("beats Feint" etc.). Flow per bus `duel`: `choose` (seat chooses, call `CM.session.duelChoose(n, seat)`), `sealed` (pass-the-device screen: "Choice sealed — pass to Black", button to continue), `round` (reveal both choices with a clash animation and stamina loss), `done` (result line, continue). Never show the first chooser's pick to the second.

## Promotion
On bus `promote`: a vertical strip of four pieces anchored to `CM.table.squareRect(to)` (chess.com style), keyboard-navigable, Escape cancels (`CM.session.promote(null)`).

## Game over / pause / how to play
- `over`: dialog with result headline (who won and how), both scores, Rematch (`CM.session.start()`; show toast if decks aren't ready) and Title.
- `CM.moments.pause()`: dialog with Resume, How to play, Fullscreen (when supported), Resign (confirm step), Quit to title (confirm step).
- `CM.moments.howToPlay()`: a short illustrated rules dialog (3 short sections: Move and draw; Play a card before moving; Chaos cards and the d6). Original copy, concise.

## Audit `tests/audit/moments.cjs`
Handoff: curtain appears, no card faces/names during it (spec §7.6), clocks don't change during it, reveal path works by keyboard, rAF deltas < 50 ms during rise/fall; seeded Chaos roll shows the die value; duel flow with both seats never exposes the first pick; promotion picker anchored within the board rect and Escape cancels; game over → Rematch and Title; pause → resign confirm; reduced-motion run; screenshots of curtain, die, duel, promotion, game over at 1440×900 and 844×390.
