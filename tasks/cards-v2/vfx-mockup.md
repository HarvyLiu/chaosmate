# Brief: VFX for the Chaos worlds, ranged moves and status cards (mockup only)

For GPT Astra (or any design agent). Build one mockup page for the user to judge. It changes no app code.

## Goal
Today the newer card effects are all the same small coloured ring on a square (`app/core/fx.js`, `onEffect`). Design a distinct, readable effect for each one below, and show them all in one page: `docs/review/vfx-v2-mockup.html`. The user picks and adjusts from the mockup; a later build session ports the chosen ones into `app/core/fx.js` and `app/styles/fx.css`.

## Read first (do not edit)
- `docs/review/fx-mockup.html`: the first effects mockup. Copy its page setup: it links `app/styles/tokens.css`, `base.css` and `cards.css`, imitates the table board with the app's tokens, and has a button per effect. Serve the repo root over http (`python -m http.server 5173`) and open `/docs/review/vfx-v2-mockup.html`.
- `docs/review/fx-plan.md`: the rules the shipped effects follow (look "Wild", reduced motion, frame budget).
- `app/core/fx.js`: the effect helpers that exist (`ring`, `trail`, `glow`, `wave`, `shards`, `jolt`, `beam`, `puff`, `hatch`, `veil`, `floatText`, `fly`, `sweep`) and how `onMove` and `onEffect` fire. Reuse their style where it fits.
- `app/styles/tokens.css`: colours. Status colours: `--st-shield` `--st-cloak` `--st-duck` `--st-blunder` `--st-charm` `--st-plague` `--st-snare` `--st-scorch` `--st-scorch-hot`; also `--gold`, `--chaos`, the rarity colours.
- `pieces.js` `chessman(p)`: draws a piece as SVG (`p` is a letter: `K Q R B N P D`, lowercase for Black). Use it on the mockup board so the pieces look real.

## The effects to design

Priority 1: the four Chaos world cards. Today every one of them gets the same entrance: a red band across the middle of the screen with the card name and rule (`app/screens/moments.js` `showBanner`, styles `.mo-banner*` in `app/styles/moments.css`), plus a generic red sweep, glow and board jolt (`app/core/fx.js` `world()`). The user wants each world to arrive with its own effect, so a player sees at once which world it is. Keep the name and rule text readable (the band, or a replacement for it, must still show them and still be skippable by a tap or Escape). Design an entrance per world, plus a small lasting sign on the table while that world is in force, if it helps:

| World (card id) | Rule | Ideas to try (yours may be better) |
|---|---|---|
| Trial by Combat (`duel`) | Non-king captures open a secret duel. | Crossed blades or a gauntlet strike, an arena ring closing round the board. |
| Crown Run (`race`) | Win by reaching the opposite back rank with your king. | A racing line sweeping up the board toward both goal ranks, which then stay faintly lit. |
| Claim the Throne (`hill`) | Win by starting your turn with your king on a centre square, not in check. | Light converging on the four centre squares, a throne glow that stays on them. |
| Pandemonium (`chaos`) | Every move card played from now on becomes a law for both sides. | The board cracking with chaos red, cards whirling, the laws panel igniting. |

Also show the same entrance when the world is announced at the start of a Chaos table ("This game's world") and when one world replaces another ("Replaces ..."). Each entrance may run up to 1600 ms (longer than the other effects), and a tap must skip it.

Priority 2: ranged moves. In each, the mover **stays on its square**; only the target changes.

| Effect | What happens in the game | Data the effect gets |
|---|---|---|
| Fireball | An enemy rook throws a fireball along its rank or file **through any pieces** at the Dragon. The Dragon stays and gets a scorch mark (one mark, then two: two marks and anything can capture it). | `from` = rook square, `at` = Dragon square, `n` = marks now (1 or 2) |
| Burn | The Dragon burns an enemy pawn a knight's jump away; the pawn is removed. | `from` = Dragon square, `at` = pawn square, `piece` |
| Blunderbuss shot | A king holding the Blunderbuss shoots a piece two squares away in a straight line (the square between is empty); the piece is removed. | `from` = king square, `at` = target square, `piece` |

Priority 3: status moments (today all plain rings).

| Effect | What happens | Data |
|---|---|---|
| Dragon fusion | A knight becomes the Dragon; the other knight and a bishop vanish. | `at` = new Dragon, `lost` = two squares |
| Snare springs | A hidden trap kills an enemy non-king piece that stepped on it. | `at` |
| Plague death | A sick piece dies. | `at` |
| Love Potion charm and defect | Enemy pieces next to the charmed queen switch sides (one or several at once). | `at` (one square or a list) |
| Ugly Duckling grows | A duckling pawn becomes a swan (promotes in place). | `at` |
| A status card is played | Tin Soldier (shield), Red Cloak (taunt), Blunderbuss (gun on the king), Love Potion (charm), Plague Rat (sick): the moment the status lands on its piece. | `at`, the status kind |

If time is short, finish each priority fully before starting the next.

## What the page must show
- A board like the table's, with real pieces from `chessman()`, and a button per effect that sets up a small position and plays it. For the three ranged effects, show the projectile travelling from `from` to `at` (the fireball must visibly pass over the pieces between).
- A "Reduced motion" toggle: the same moments as fades only, no movement (no transform keyframes).
- A "Phone width" toggle or a second board at about 390 px wide, to check the effect still reads small.
- Under each button, one line: duration in ms, element count, and the sound you suggest (name only; sounds are synthesized by `app/core/sound.js`, no audio files).

## Rules
- CSS and the Web Animations API only. Animate `transform` and `opacity` only (no animating `box-shadow`, `filter` blur or layout properties). No canvas, WebGL, images, video or audio files, no libraries, no new fonts.
- At most about 30 elements per effect, removed when it ends. Each effect lasts 300 to 900 ms (a world entrance up to 1600 ms, skippable); it must never hide the board for longer than that.
- Use only the existing colour tokens (above). One look with the shipped effects: rings, trails, shards, glow. Bolder for the Legendary and Mythic moments, quieter for small ones.
- A world entrance may cover the table only while it plays; afterwards any lasting sign must leave every square, piece and highlight readable.
- The mover stays put in the ranged effects: do not move the rook, the Dragon or the king.
- Privacy: nothing may reveal a hidden snare before it springs.
- ASCII only in the file (write any non-ASCII as `\u` escapes in JS or `\` escapes in CSS).
- Edit nothing outside `docs/review/vfx-v2-mockup.html`. Do not commit.

## Check before reporting
- Open the page over http, click every button in normal and reduced-motion mode, and at both widths; take a screenshot of each ranged effect mid-flight and of the finished state.
- The browser console shows no errors.
- Report: the page path, the screenshot paths (each world entrance at its peak too), the list of effects done and not done, and anything you changed from this brief and why.
