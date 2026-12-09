# UI v3 research: board, hand, title screen, motion

Research date: 2026-12-10. **(inferred)** marks my own reasoning or reading of a screenshot, not something a source states. Screenshots are in `%TEMP%\opencode\ref\`, outside the repo. chess.com and the Hearthstone wiki blocked headless Chrome with a Cloudflare check. lichess.org/tv loaded at phone sizes but not at desktop size.

## 1. Card-game hand UX (Hearthstone, Marvel Snap, LoR)

- Hearthstone shows your hand face-up at the bottom of the screen and the opponent's hand face-down at the top. Cards you can play glow green, and cards with an effect enabled by the current game state glow yellow. https://hearthstone.wiki.gg/wiki/Hand
- Hearthstone's hand limit is 10 cards. A card drawn into a full hand is destroyed and shown to both players, so the layout must fit 10 cards. https://hearthstone.wiki.gg/wiki/Hand
- Hearthstone plays cards by dragging. Tradeable cards are traded by dragging the card into your deck. https://hearthstone.fandom.com/wiki/Tradeable (search snippet)
- GDC 2015, "Hearthstone: How to Create an Immersive User Interface" (Derek Sakamoto): only the abstract and the "our game is UI" quote are freely readable. The talk covered designing, scrapping and redesigning the UI, plus cross-platform work. https://www.gdcvault.com/play/1022036/Hearthstone-How-to-Create-an · https://www.gamedeveloper.com/design/video-designing-an-immersive-user-interface-for-i-hearthstone-i-
- Coverage of the talk says it stressed the game's **physicality**, which sets it apart from other digital card games. Video: https://www.youtube.com/watch?v=axkPXCNjOh8. Summary: https://blizzardwatch.com/2015/03/07/gdc-takes-a-look-behind-the-scenes-of-hearthstone-development/
- Marvel Snap: the official guide covers the rules (3 locations, 12-card deck, 6 turns). It says PC "brings mouse functionality as opposed to mobile devices relying on touchscreens" and plays "largely the same" as mobile. It does not describe how the hand behaves. https://www.marvel.com/articles/games/a-starter-guide-on-how-to-play-marvel-snap
- LoR on phones shows the hand in the bottom-right of the screen, according to a third-party developer who rebuilt it (a secondary source). https://editor.phaser.io/news/2021/05/legends-of-runeterra-hand-draw-tutorial
- **Not sourced:** the exact hover scale, lift height, rotation, how far neighbours move, how much of each card shows at rest, and tap-to-expand on mobile, for all three games. The talk video has no free transcript, and the wiki screenshots were blocked.

## 2. chess.com and lichess game screens

- lichess sizes the board by the smaller of the available width and height. In the 2-column layout the formula is `min(100vw − gap − 240px table − 2·margin − 20px scrollbar, 100vh − header − 1rem)` × `board-scale`. https://github.com/lichess-org/lila/blob/master/ui/lib/css/abstract/_uniboard.scss
- The `board-scale` zoom setting maps 0–100% to 0.25–1.0 (`zoom·0.75 + 0.25`). The side table is `minmax(240px, 400px)`, and the 3-column side panel is `minmax(250px, 350px)`. https://github.com/lichess-org/lila/blob/master/ui/lib/css/layout/_uniboard.scss
- Desktop and landscape (≥ col2) lay out as `board | table`. The table column stacks, from top to bottom: opponent material, clock, user, then moves and controls, then your user, clock and material. The board spans every row. https://github.com/lichess-org/lila/blob/master/ui/round/css/_app-layout.scss
- Portrait phone (col1 = narrow and portrait): one column holding opponent user+clock, material, board, material, your user+clock, controls and moves. The clock shares a grid cell with the player name. https://github.com/lichess-org/lila/blob/master/ui/round/css/_app-layout.scss
- The breakpoints are orientation-driven. col1 is `max-width: small AND portrait`. Any landscape viewport gets ≥ col2, so a landscape phone puts the board left and the table right. A "squeeze" table of 200–240px applies to narrow landscape. https://github.com/lichess-org/lila/blob/master/ui/lib/css/abstract/_media-queries.scss
- My captures confirm this. At 844×390 the board fills the height on the left, with clock/name/controls/name/clock on the right. At 390×844 the board is full width, with the name+clock bar directly above and below it and the move list underneath. (inferred from `lichess-land.png` and `lichess-port.png`)
- lichess gates hover effects behind `(hover: hover) and (pointer: fine)` and has a separate no-hover query for touch. https://github.com/lichess-org/lila/blob/master/ui/lib/css/abstract/_media-queries.scss
- chessground highlight colours:
  - last move: `rgba(155,199,0,.41)` fill
  - selected square: `rgba(20,85,30,.5)`
  - legal destination on an empty square: a green dot about 22% of the square
  - legal destination on an occupied square: a corner ring at 80% radius
  - hovered destination: `rgba(20,85,30,.3)`
  - check: red radial gradient
  - https://github.com/lichess-org/chessground/blob/master/assets/chessground.brown.css
- chessground defaults:
  - piece animation 200 ms, and anything under 70 ms is disabled
  - a drag starts after 3 px
  - touch screens default to tap-tap moves instead of drag
  - pieces use `will-change: transform` and `pointer-events: none`, so the squares receive the input
  - https://github.com/lichess-org/chessground/blob/master/src/state.ts · https://github.com/lichess-org/chessground/blob/master/src/config.ts · https://github.com/lichess-org/chessground/blob/master/assets/chessground.base.css
- chess.com: clicking a piece shows dots on its legal squares ("Show Legal Moves", on by default, toggled in Settings › Gameplay on web and Settings › Board on mobile). https://support.chess.com/en/articles/8708625-how-do-i-turn-on-off-the-legal-moves-dots-on-the-board
- **Not sourced:** chess.com's layout and its highlight colours. Its pages blocked headless capture.

## 3. Title and main menus

- Balatro, bottom row from left to right: Profile, **Play**, Options, Quit (desktop only), Collection. Languages and Links buttons also appear. A logo animation and Jimbo popping up from below come before the menu, which appears when that finishes or on a tap. The "A" in the logo is an interactive Ace of Spades. https://balatrowiki.org/w/Main_menu
- Balatro gives Play its own position in the row. (inferred) https://balatrowiki.org/w/Main_menu
- Minecraft Java title screen has about 8 options: Singleplayer, Multiplayer, Realms, Options, Quit, plus small Language, Accessibility and Friends buttons. The logo has a random splash text, and the version is at the bottom. https://minecraft.wiki/w/Title_screen
- Minecraft's ambient loop is a "slowly panning" panorama behind every menu. Its speed has an accessibility setting, and the Bedrock "Screen Animations" setting turns it off. https://minecraft.wiki/w/Panorama
- The Bedrock redesign plays a logo/splash loading animation first. Then the menu appears with Play, Marketplace and Dressing Room on the left, and Settings and Inbox as icons in the top right. https://minecraft.wiki/w/Title_screen
- Across both games: one large primary action plus 3–5 secondary items, with settings and social shown as icons. Motion is a one-time intro followed by a slow ambient loop that can be turned off. (inferred)
- **Not sourced:** the Hearthstone, Marvel Snap, Slay the Spire and Nintendo title menus. The pages were blocked or no primary text was found.

## 4. Web motion engineering

- Animate `transform` and `opacity`. Avoid any property that triggers layout or paint. `will-change` can force a layer. https://web.dev/articles/animations-guide
- FLIP means First, Last, Invert, Play:
  1. Measure the element's start position with `getBoundingClientRect`.
  2. Apply the final layout and measure again.
  3. Apply an inverse `transform` so it looks unchanged.
  4. Animate that transform back to none (WAAPI example: 300 ms, `cubic-bezier(0,0,0.32,1)`).
  - Do the measuring inside the 100 ms after input, and don't start a new FLIP while one is running.
  - https://aerotwist.com/blog/flip-your-animations/
- CSS transitions do not run on an element's initial style update (when it first renders, or when it leaves `display:none`). https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@starting-style
- Setting `innerHTML` "replaces all the element's descendants". https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML
- Together, those two points mean re-rendering with `innerHTML` creates fresh nodes. Any running transition or `:hover` state is lost, and the new node snaps instead of animating. (inferred)
- Transforms change rendered geometry and `getBoundingClientRect()` but not layout. https://drafts.csswg.org/css-transforms-1/#transform-rendering
- So if the hovered element itself lifts out from under the pointer, `:hover` can flip off and on (jitter). The fix is a stationary hit box, with the hover rule on that box and a child visual that does the moving and has `pointer-events:none` (as chessground does with pieces). (inferred)
- Carbon motion:
  - durations: fast-01 70, fast-02 110, moderate-01 150, moderate-02 240, slow-01 400, slow-02 700 ms
  - micro-interactions: 90–120 ms with ease-out
  - productive standard easing `cubic-bezier(0.2,0,0.38,0.9)`, entrance `(0,0,0.38,0.9)`, exit `(0.2,0,1,0.9)`
  - expressive standard easing `(0.4,0.14,0.3,1)`
  - "expressive" motion is for the primary action and page entry
  - https://carbondesignsystem.com/building-blocks/foundations/motion/overview/
- Material 3 tokens (from Flutter's generated token file):
  - durations: short1–4 = 50/100/150/200, medium1–4 = 250–400, long1–4 = 450–600, extralong = 700–1000 ms
  - easing: standard `(0.2,0,0,1)`, emphasizedDecelerate `(0.05,0.7,0.1,1)`, emphasizedAccelerate `(0.3,0,0.8,0.15)`
  - https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/motion.dart (spec: https://m3.material.io/styles/motion/easing-and-duration/tokens-specs)
- View Transitions: feature-detect `document.startViewTransition`. If it's missing, call the update function directly and the change is applied with no animation. If the update promise rejects, the transition is abandoned. https://developer.mozilla.org/en-US/docs/Web/API/Document/startViewTransition
- `prefers-reduced-motion: reduce` is widely supported (since Jan 2020). Replace scaling and panning, which are vestibular triggers, with a dissolve. https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
- WCAG 2.3.3: motion triggered by interaction must be possible to turn off unless it is essential. Opacity and colour changes don't count as "motion". https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html
- Fullscreen on iOS Safari: `requestFullscreen` arrived in 16.4 and works only on iPad, not iPhone. It shows an overlay button that can't be disabled, and swiping down exits, which MDN calls "unsuitable for … games". https://github.com/mdn/browser-compat-data/blob/main/api/Element.json
- `screen.orientation.lock()`:
  - works on Chrome Android 38+ and Firefox 144+
  - desktop Chrome always throws `NotSupportedError`
  - Safari and iOS have no support at all, and neither does Android WebView
  - it usually needs fullscreen and a mobile device
  - https://github.com/mdn/browser-compat-data/blob/main/api/ScreenOrientation.json · https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/lock

## Design implications for Chaosmate

1. **Board size:** `--board: min(100dvh − topbar − handPeek − 2·pad, 100vw − sidePanel(min 200–240px) − gap − 2·pad)` in landscape. In portrait, use `min(100vw − 2·pad, 100dvh − 2·playerBar − handPeek − controls)`. Test: the board stays square and fully on screen at 1366×768, 844×390 and 390×844.
2. **Layout by orientation (as lichess does):** portrait puts the opponent bar above the board and the active player's bar below. Landscape puts the board on the left (centred within its column) and a side column on the right with opponent on top, log and actions in the middle, and the active player at the bottom. Test: a DOM check of the grid areas at both orientations.
3. **Highlights:**
   - last move: translucent yellow-green fill (about α .4)
   - selected square: darker green fill (α .5)
   - legal empty square: dot at about 22% of the square
   - legal capture: corner ring
   - check: red radial
   - card-affected squares: a distinct hue, never the same green
   - Test: each class appears on the right squares after a move.
4. **Piece moves:** 200 ms slide using transform only. Touch uses tap-tap (no drag), and pointer devices may drag once moved past 3 px. Test: unit check of the duration and an e2e tap-tap move on a touch emulation.
5. **Hand at rest (our choice; Hearthstone's numbers weren't sourced):**
   - anchored to the bottom edge, below and centred on the board
   - shows the top 45–55% of each card
   - card step = `min(cardW·0.9, (handW − cardW)/(n−1))`, so 10 cards (Hearthstone's maximum) fit within the board width
   - Test: no card overflows the viewport with n=10 at 844×390.
6. **Hover lift (our choice):**
   - the hovered card rises until it is fully visible, scaled 1.15–1.25 and upright (0° rotation), with z-index above everything
   - neighbours shift outward by ≤ 0.25·cardW
   - all of it with `transform` only
   - Test: computed `transform` changes and `top`/`left`/`width` don't.
7. **Stationary hit targets:** each card is a fixed slot. `:hover` and pointer handlers sit on the slot, and the inner visual moves with `pointer-events:none`. Hover lift applies only under `(hover:hover) and (pointer:fine)`. On touch, the first tap lifts the card and a second tap or a drag plays it. Test: moving the pointer 1 px inside a lifted card fires no `pointerleave`.
8. **No DOM replacement mid-interaction:** keep hand and board nodes keyed and persistent, and update them through classes, attributes and text. Animate reorders, draws and plays with FLIP via WAAPI, and measure within 100 ms of the input. Test: a MutationObserver sees 0 removed card or square nodes during a hover and during a move.
9. **Motion tokens:**
   - hover in/out: 150 ms (Carbon moderate-01 / M3 short3)
   - button press: 100 ms
   - card play or draw flight: 300–400 ms
   - title entrance: ≤ 500 ms, played once
   - easing: entrance `cubic-bezier(0.05,0.7,0.1,1)`, exit `cubic-bezier(0.3,0,0.8,0.15)`, in-place `cubic-bezier(0.2,0,0,1)`
   - Test: CSS custom properties exist, and lint finds no animated `top`/`left`/`width`/`height`/`box-shadow`.
10. **Title screen:**
    - one dominant **Play** button (largest, centred, expressive easing)
    - at most 4 secondary items: How to play, Cards, Settings, plus Fullscreen as an icon
    - one entrance animation, then a slow ambient loop that pauses under reduced motion
    - a tap anywhere skips the intro
    - no website chrome (nav bar, footer, links)
    - Test: a DOM check for exactly one primary button and ≤ 5 top-level actions.
11. **Reduced motion:** under `prefers-reduced-motion: reduce`, replace slides, lifts and scales with opacity changes ≤ 150 ms or instant changes, and stop the ambient loop. Hover feedback becomes an outline or glow only. Test: emulate the media feature and assert no `transform` animations run.
12. **Fullscreen/orientation:**
    - offer Fullscreen only when `document.fullscreenEnabled` is true, and call it from a tap
    - then call `screen.orientation.lock('landscape')` in try/catch
    - on iPhone (no Element fullscreen, no orientation lock), keep a full portrait layout and show a dismissible "rotate for the larger board" hint
    - use View Transitions only for screen changes, feature-detected, with an instant swap as the fallback
    - Test: with the APIs stubbed out, the button is hidden and no errors are logged.
