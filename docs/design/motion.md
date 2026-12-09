# Motion (revision 2, MG-023)

Principle: motion happens where the cave is: windows open, objects open, depth shifts with the pointer. It answers the user's pointer or focus, or it marks one entrance. Not used: scroll-triggered fade-up on sections, looping or pulsing elements, auto-advancing carousels, bouncing.

Tokens: durations `--mg-duration-*`, easings `--mg-ease-*` (see `tokens.css`). New: `--mg-duration-hover` 420ms, `--mg-duration-reveal` 900ms, `--mg-ease-cave` `cubic-bezier(0.22, 0.8, 0.2, 1)` (fast out, long settle). Research and rationale: `interaction-research.md`. Shapes: `cave-geometry.md`.

## Rules
1. Repeated and hover effects animate only `transform` (and individual `translate`, `scale`, `rotate`) and `opacity`. `clip-path` is animated only for the hero window opening (once) and for the shoulder morph of the single hovered window. `grid-template-rows`/`height` only for disclosures. Never layout properties in lists.
2. Response to input starts within 100ms. Hover/press: `--mg-duration-fast`. Window and reveal changes: `--mg-duration-hover` (420ms). Opening/closing panels: `--mg-duration-base`. Drawers/dialogs: `--mg-duration-slow`. Exits are about 60% of entry duration, ease-exit; reveals reverse with the same curve.
3. `prefers-reduced-motion: reduce`: tokens collapse to 0.01ms in `tokens.css`; additionally the hero opening and layer settle are removed (final state at once), pointer parallax is off, scrubbing is off, touch "peek" is off, scroll-linked push-in is off. Hover and focus states still flip, instantly, so no information is lost. No information is conveyed by motion alone.
4. Nothing animates continuously. Loading uses a static skeleton plus a single opacity shimmer at most 1.2s per cycle (stopped under reduced motion; skeleton stays).
5. Focus changes are never animated away; focus rings appear instantly.
6. Active state for any reveal is `:hover`, `:focus-within`, or the `.is-peek` class (touch). Always all three.
7. Resting state is the finished picture. No animation may leave a window empty or hidden before it runs (static captures, no-JS, and slow devices must look correct).

## The one orchestrated moment: the cave opens (homepage hero)
- Where: homepage hero window, on first paint (and on the gift-box detail window). Plays once per page load.
- What: `clip-path` goes from five identical points at the apex, `polygon(50% 0, 50% 0, 50% 0, 50% 0, 50% 0)`, to the steep gable over 900ms with `--mg-ease-cave`: the roof appears first and the walls fall away to the sides and floor, like a cave mouth opening. At the same time the three picture layers settle from `scale(1.16)` to 1 with 0 / 80 / 160ms delays (back, middle, front), so depth reads. The headline is already visible at t=0 (never hidden), and the CTA is focusable at t=0.
- Image: `fetchpriority="high"`; the animation starts when the image is decoded; if it has not started within 300ms the final state is shown.
- Reduced motion or no JS: final state immediately.
- LCP note: the clip-path start state paints nothing, so LCP could be delayed by 900ms. Frontend must measure; if LCP regresses, start the clip from a 40% triangle instead of a point, or run the settle only.

## Window states (all cave windows)
| State | What changes | Property | Timing |
|---|---|---|---|
| Rest | Shoulder at preset (steep 54 / mid 38 / low 18%), echoes at scale 1.07 / 1.14, light shaft at 5% | | |
| Hover or focus-within | Shoulder rises (steep to 46%, mid to 28%, low to 12%); echoes scale to 1.12 / 1.24 (cards) or the rings scale 1.035 (hero); picture scale 1.06-1.10 with a small upward translate; light shaft brightens to 10-12% and shifts up to 6% sideways; title underline in ember | `--s` (clip), `transform`, `scale`, `translate`, `opacity` | 420ms, ease-cave |
| Pointer move (hero, gift-box detail) | Parallax: back layer 8px, middle 16px, front 30px follow the pointer; rings move -10px (opposite); light shaft follows | `transform` on three layers, `translate` on shaft | 500ms ease-cave, rAF-throttled |
| Entrance (hero) | The cave opens (above) | `clip-path`, `scale` | 900ms |
| Entrance (categories, gift boxes) | Picture settles from `scale(1.2)` to 1 as the window enters the viewport (scroll-linked via `animation-timeline: view()`, range `entry 0% cover 40%`; plain 1s settle on load where unsupported) | `scale` | scroll-driven |
| Active (pressed) | None beyond hover | | |
| Disabled / out of stock | No reveal changes except push-in; picture at 45% opacity | | |

## Product-card reveals (see `interaction-research.md` for choice)
| Reveal | Mechanism | Timing |
|---|---|---|
| Frames | Frame 1 fades out and slides -6%, the selected frame fades in and slides from +6%; selected by pointer x (3 equal zones) or frame 2 on focus; three triangular ticks at the bottom, active in ember-400 | 220ms fade, 420ms slide |
| Open (wallet) | Whole object `translate: 50% 0` (re-centres the opened wallet); cover `rotateY(-180deg)` about its left edge under `perspective: 900px`; cards `translate: 0 -46%` staggered 0/70/140ms; banknote `translate: 0 -8%` | 420ms, ease-cave |
| Lid lift (gift box) | Lid `translate(-6px, -48px) rotate(-8deg)` about its bottom-left corner; items rise 26 / 32 / 22 units staggered 0/60/120ms | 420ms, ease-cave |
| Push-in | Picture `scale(1.1)` and shoulder morph | 420ms |
Touch: no hover. Each card plays its reveal once for 2.2s when 70% visible ("peek"), only when `(hover: none)` and motion is allowed.

## Functional motion (answers an action)
| Interaction | Behaviour | Duration / ease |
|---|---|---|
| Add to cart | Button label swaps to "Əlavə olundu" with check icon; header cart count increments with a 1-step vertical roll; mini-cart drawer does NOT auto-open on mobile, opens on desktop | fast / settle |
| Drawer (mini-cart, mobile nav, filters) | Slide from edge 100% -> 0, scrim fades; focus moves into drawer | slow / settle; exit fast |
| Dialog | Fade + 8px rise; scrim fade | base |
| Accordion/disclosure | Height/`grid-template-rows` expand, chevron rotates 180deg | base / standard |
| Gallery image change | 140ms cross-fade; no sliding carousel autoplay (autoplay is forbidden) | fast |
| Gift-box open/closed toggle | 140ms cross-fade between the two views | fast |
| Large link (homepage recipient list) | Text slides 0.9em right and a triangular marker slides in from the left and turns ember; colour turns ember-400 | 420ms, ease-cave |
| Box builder: item added | Item thumbnail moves into its layer slot (translate from the item to the slot, max 360ms); capacity glyph square fills; screen-reader live region announces | slow / settle |
| Filter apply | Results fade to 0.5 opacity while loading, then swap; result count in live region | fast |
| Toasts | Slide 16px + fade; auto-dismiss 6s unless it contains an action (then persist until dismissed); pausable on hover/focus | base |
| Form errors | Instant; focus moves to first invalid field or error summary; no shake | none |
| Checkout step change | Content swaps without slide; focus moves to the step heading; progress marker updates | none/fast |

## Page transitions
Cross-document or client routing: no animated transitions; scroll to top and move focus to `<h1>` (or `main`) on route change; announce the new page title in a polite live region.

## Admin
Same tokens; only disclosure, drawer, dialog, toast, and row-reorder motion. No window reveals, no parallax, no frames. Drag reordering shows a 2px ember insertion line; reduced motion moves the item without animation. Every drag has a keyboard and button alternative (WCAG 2.5.7).

## Performance budget (summary; full note in `interaction-research.md`)
At most one hover reveal and one window animation at any moment; no new libraries; about 80 lines of vanilla JS for parallax, scrub and peek; transform/opacity only for repeated effects; `will-change` only on hero layers during entrance.
