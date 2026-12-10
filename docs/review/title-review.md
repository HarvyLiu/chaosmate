# Title screen review

Verdict: the title clashes mildly with the rest. The wordmark and the painted night sky belong to a different, more "rendered" game than the flat, tactile table and board.

## 1. In-game visual language

- **Palette:** deep felt greens (`--felt-0..4`, #0b2019 to #2b5e47), cream paper (`--cream-0..2`), one gold accent (#f4c14f), chaos red used sparingly. The board is the familiar green/cream pair.
- **Surfaces:** flat fills with a hard offset edge (`--btn-edge` 3-4px in felt-0) plus one soft shadow. No bevels, no gradients on controls, no glow.
- **Shapes:** chunky, rounded, simple. Radii are 6 (board), 10 (card), 14 (panel), pill (buttons).
- **Line weight:** thick ink outlines on pieces and objective badges; thin 1px inner rules on cream panels.
- **Type:** one display serif (Iowan/Palatino/Georgia, weight 850, tracking -0.02em) in flat cream or ink with a hard dark offset ("Pass to Black"); system sans for UI. Small gold letter-spaced labels.
- **Lighting:** none cast. Depth comes from the offset edge and a soft vignette of felt (lighter centre, darker edges), not from light sources.
- **Card art:** dark ink panel, two or three flat shapes in cream/gold/sage, no texture. Rarity is carried by the header colour.
- **Atmosphere:** subtle diagonal weave on the felt (setup, curtain). Quiet and low contrast.

## 2. Title elements

| Element | Call | Reason |
|---|---|---|
| Sky/mountain/castle (`kingdom.svg`) | **Replace** (re-ink) | Blue-purple sky (#101e34 to #344c63), pink/peach horizon and lavender mountains appear nowhere in the tokens. Layered haze, ripples and gradients are a painterly language the game never uses. The scrim already fights this by tinting it felt-green, which muddies it. |
| Rook-shaped citadel, moon, saffron pennants | **Keep the ideas** | Rook towers are a genuine chess tie, and the gold moon matches `--gold`. Redraw as flat shapes. |
| Mist and scrim | **Adjust** | Keep a gentle drift. Once the art is in-palette the scrim can be lighter, since it will no longer be correcting colour. |
| Wordmark "Chaosmate" | **Adjust** | Six stacked text-shadows, a gradient face, a text-stroke and a sheen make a 3D carved look. Nothing else in the game is bevelled. The typeface itself fits. |
| Gold ornament rule | **Keep** | The diamond echoes the menu marker and rarity diamonds. |
| Tagline | **Keep** | Italic serif in cream with the gold word matches the display type. Portrait pill backing is fine. |
| Menu (Play, Collection, How to play) | **Keep** | Same offset-edge buttons as Setup. It is the strongest link between title and game. |
| Card fan | **Keep** | It is the real card component, so it already speaks in-game. The 10 degree tilt is a nice touch. |
| Card art, general | **Adjust** | In the Collection shot, Cold Feet, Moon Courier, Echoing Hooves and Castle Stile use low-contrast sage on ink and read as mud. Rain Boots, Masquerade, Pocket Watch and Silk Slippers read at once: cream or gold on dark, one clear silhouette. Treat those four as the standard. |
| Version chip, fullscreen button | **Keep** | |

## 3. Fix ideas

1. **Re-ink the background in the game's palette (biggest win).** Rebuild `kingdom.svg` with the same composition but flat fills only: sky from felt-1 to felt-3, a flat cream-to-gold moon, ridges stepping felt-2, felt-3, felt-4, citadel silhouette in felt-0 with lit windows and pennants in `--gold`. Drop ripples, haze gradients and the peach horizon. One warm colour (gold) carries the moon, windows and pennants. The scene still feels like moonrise, but it now belongs to the table.
2. **Make the board the landscape.** Replace the river and foreground with a tilted `--board-light`/`--board-dark` checker plane rising from the bottom edge, with the rook citadel standing on it as a flat piece. The card fan lands on the squares. This gives the sense of occasion and ties title to board in one image, without adding a new component type.
3. **Flatten the wordmark to the game's own treatment.** Use solid `--cream-0` with the hard offset edge (4px, `--felt-0`) and a thin gold underline, as `Pass to Black` does. Keep the typeface, weight and tracking. Keep the sheen sweep once on entrance only, as the single moment of flourish. Delete the stacked shadows, gradient fill and stroke.

Suggested order: 3 (CSS only, low risk), then 1, then 2. Fixing card art contrast (Cold Feet, Moon Courier, Echoing Hooves, Castle Stile) is separate work in `card-art.js`, not covered here.
