# Chaosmate art direction: title and card plates

**Status (2026-12-10):** title Direction A is built (`app/screens/title.js`, `app/styles/title.css`). Section 3 below is **superseded**: the user rejected its sparse diagram plates. The card style in use, and the one to follow for every new card, is `docs/review/plate-brief.md`. Sections 3 and 4 stay only as the record of the review.

Sources: `docs/review/title-review.md`, `docs/review/card-art-review.md`, `docs/review/shots/`, `app/styles/tokens.css`. Where this file and the reviews disagree, this file wins.

## 1. Verdict

Yes, the title clashes. The table is a lit, flat, top-down board on felt: green/cream squares, chunky outlined pieces, cream panels, one hard offset edge for depth. The title is a painted night poster (blue-purple sky #101e34, peach horizon, lavender ridges, pink roof cones, river ripples) under a gold wordmark carved with six stacked shadows, a gradient face and a sheen. Only the menu and the card fan belong to the game. A recolour alone will not fix it: the title should show the thing you are about to play on.

Where I differ from the reviewers:
- **Plate darkness is not the problem.** Gold on a mid pine plate (#507764) loses its contrast, and the hand sits on dark felt, so a dark plate in a cream frame repeats the table's dark-felt-around-bright-board pairing. The "night" comes from star flecks, moons and mountain horizons. Keep the plate dark; replace the stars with a dark board checker.
- **The muddy cards fail for different reasons.** Only Echoing Hooves is sage-on-ink mud. Cold Feet puts gold on cream. Castle Stile and Moon Courier read clearly, but as a lizard and two hands.
- **Silk Slippers is no standard.** It reads at once, as a swan, and teaches nothing about the bishop's sidestep.
- **The hand shows more than a strip:** header, name and the top ~40% of the plate. The identifying part of a subject must sit in the top half.
- **A sheen on a flat wordmark reads as metal again.** Direction A replaces it.

## 2. Title directions

### A. The table, stamped (recommended)

The title is the table itself: game felt, a large tilted corner of the real board bleeding off the right edge, two oversized pieces on it, and the card fan lying across its squares as if just played. The wordmark uses the game's flat display type, and only "Chaos" is out of order: its letters sit knocked askew like toppled pieces while "mate" stands straight.

- **Background:** `radial-gradient(ellipse at 62% 45%, #1f4a38, #17382b 45%, #0b2019)` plus the setup screen's diagonal weave. New board-corner SVG: 5 x 4 squares, rotated -8 degrees, dimmed so the menu wins: light #b3b9a2, dark #597844 (board tokens mixed 25% with felt-0); corner radius 6, hard edge 8 px #0b2019. `pieces.js` silhouettes at 1.4 squares tall: white rook (#fffaf0, outline #1b2420), black knight (#1b2420). One square carries the card-target diamond (#f4c14f, outline #1b2420). No coordinates or hover, so it never reads as clickable.
- **Wordmark:** live text, `--font-display` 900, tracking -0.03em, current size, flat #fffaf0, one hard edge `0 6px 0 #0b2019`. "Chaos" letters in spans at fixed tilts (-4, 3, -2, 5, -3 degrees, y within 3 px); parent has `aria-label="Chaosmate"`. No outlined font files: Palatino and Iowan are licensed system fonts.
- **Entrance (the one moment):** "Chaos" starts at double its tilts and settles in 400 ms with `--ease-enter` as the fan lands. Reduced motion: at rest.
- **Tagline:** "Chess, with a wild card." italic 600, #fbf1d9, `0 2px 0 #0b2019`, no gold word: gold is reserved for Play and the diamond.
- **Fan:** bottom right, on the board, tilts -12, -6, 2 degrees, `--elevation`.
- **Kept:** layout grid, ornament rule, menu and marker, fan component, version chip, fullscreen. **Dropped:** `kingdom.svg`, mist, night scrim (a left felt fade stays for menu contrast).
- **Risk:** plainer than a castle, and could pass for a live board (dimming, tilt and crop answer that). Tilts under 3 degrees look like a font bug; check metrics with the Georgia fallback.

### B. Moonrise, re-inked

Keep the castle-and-moon composition, redrawn flat in the felt palette as the title review proposes. The wordmark keeps its shape and loses the carving.

- **Background:** three flat sky bands #10291f, #17382b, #1f4a38. Moon #f1e2bd with a #c8902a crescent shade. Ridges #1f4a38 and #2b5e47. Citadel #0b2019 with rook crenellations only, windows and pennants #f4c14f. Foreground slope a dark checker (#17382b/#1f4a38). No ripples, haze, peach, pink or stars.
- **Wordmark:** flat #fffaf0, `0 4px 0 #0b2019, 0 10px 24px rgba(0,0,0,.35)`. Sheen once on entrance at half strength.
- **Tagline, fan, menu, ornament:** as now. Mist kept, cream tints only.
- **Risk:** it still shows a place the game never visits; it closes the colour gap, not the style gap.

**Why A:** the complaint is that the title looks like another game. A shows the board, pieces and diamond the player meets one click later, from existing tokens and silhouettes. B recolours the poster.

## 3. Card plate style guide (superseded, see `docs/review/plate-brief.md`)

For all 27 plates in `cardFace()` (`card-art.js`) and any new one.

- **Canvas:** `viewBox="0 0 160 104"`, plate rect first. Rendered from 90 px wide (0.56 px per unit) to ~225 px (Collection).
- **Ground (replaces flecks):** dark checker, 26-unit squares from (2, 0), 6 x 4, crops allowed. Dark squares #17382b, light #1f4a38. Plate fill #17382b (the `--plate` var already allows this). Remove the fleck generator.
- **Camera:** the in-game diagram view: squares from above, pieces as upright silhouettes. Forward is up. No horizons, mountains, skies or moons.
- **Palette (only these):** subject #f4c14f, shade #c8902a; secondary #fbf1d9; other pieces and obstacles #739552; outline #0b2019; ground as above. Optional, once: origin square #95a961 (the last-move overlay on felt-3). No rarity colours.
- **Strokes:** outline 2.5 units (1.4 px at 90 px), round joins. Detail lines 2 units minimum, 3 at most. Move path: #fbf1d9 dashed, 3 units, dash `5 4`, ending on a gold diamond 12 units across, outlined #0b2019.
- **Budget:** 6 filled shapes, 3 detail lines, 1 path; nothing under 8 units.
- **Subject:** one gold subject. On move cards it is the moving piece, 34 to 42 units tall, on its square, with the path. The pun (boots, frog, mask) appears only as a prop the piece wears or holds. Rule-only and victory cards show one object or the goal on the checker.
- **Silhouette test:** fill all shapes black on white at 90 px. The subject must be nameable, span 30% of the width, and its identifying part (crown, knight head, mitre, crenellations) must sit above y = 52.
- **Forbidden:** gradients, filters, opacity, hatching, flecks, text, ink-coloured subjects, gold or cream on light shapes, sage-on-pine detail, two gold masses, hands as subject, scenery.

## 4. Redraw list

**Redraw (8):**
- `retreat` Cold Feet: gold pawn, cream frost at its base, path one square down.
- `tunnel` Trapdoor: gold rook sinking into a hatch on one edge square, rising from a hatch on the opposite edge, dashed arc under the rank.
- `relay` Moon Courier: gold knight carrying a cream letter, path one square up.
- `slip` Silk Slippers: gold bishop gliding one square sideways on a cream ribbon.
- `vault` Castle Stile: gold rook arcing over an adjacent #739552 pawn to the empty square beyond.
- `echo` Echoing Hooves: gold knight, path two squares diagonally, two cream hoofprint arcs along it.
- `phoenix` Ashen Foal: gold knight on the captured square, a cream pawn rising from ash on the square it left.
- `orbit` Orbital Crown: gold queen, a cream ring round her crown stretched into a knight's L.

**Tweak (11):**
- `boots`: pawn in the gold boot, path one square sideways.
- `leap`: frog-legged pawn, arc over exactly two squares up.
- `lance`: pawn with the fork as a lance, path two squares diagonally over an empty square.
- `compass`: compass face only, 8 ticks, on a pawn's square; map dropped.
- `mask`: gold bishop wearing the mask, knight's L path.
- `tower`: gold rook with the bell in its crenellations, knight's L.
- `ram`: horned gold pawn, #739552 piece straight ahead.
- `ferryman`: gold knight in the boat crossing to the mirrored file.
- `anchor`: bishop holding the anchor, path two squares straight down.
- `swap`: gold and cream crowns on opposite squares, two arrows trading places.
- `hill`: gold king on the four centre squares tinted #95a961; mountain dropped.

**Restyle only (8):** `watch`, `feint`, `tiptoe`, `escort`, `mirror`, `borrow`, `duel`, `race`: new ground, palette, strokes.

**Mockup samples:** `echo` (worst in both reviews; diagonal path and diamond), `retreat` (both reviews; fixes gold-on-light), `watch` (a kept card restyled on the checker).
