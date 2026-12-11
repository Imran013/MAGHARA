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
Superseded by "Revision 3" section 1 below (cave-mouth route transition). Unchanged: scroll to top and move focus to `<h1>` (or `main`) on route change; announce the new page title in a polite live region. No motion is required to use the UI.

## Admin
Same tokens; only disclosure, drawer, dialog, toast, and row-reorder motion. No window reveals, no parallax, no frames. Drag reordering shows a 2px ember insertion line; reduced motion moves the item without animation. Every drag has a keyboard and button alternative (WCAG 2.5.7).

## Revision 3 (MG-097): route transition, scroll weight, link underline, cursor
Reference ideas and what was rejected: `xdragency-notes.md`. This revision relaxes the line in the intro "Not used: scroll-triggered fade-up on sections" only as defined in section 2 (a heavy one-shot reveal, never a fade-up). All other rules above still apply.

### New tokens (add to `tokens.css`/`tokens.json` by the frontend slice)
| Token | Value | Use |
|---|---|---|
| `--mg-ease-stone` | `cubic-bezier(0.16, 1, 0.3, 1)` | Heavy ease-out for reveals and the route cave (starts fast, long settle) |
| `--mg-duration-route-in` | 320ms | Cave closes (covers the old page) |
| `--mg-duration-route-out` | 280ms | Cave opens (reveals the new page) |
| `--mg-duration-underline` | 320ms | Link underline draw |
| `--mg-reveal-distance` | 24px | Reveal translate |
All collapse to 0.01ms under reduced motion with the existing token block.

### 1. Route transition: the cave mouth (storefront only)
- Trigger: client navigation between storefront pages that are not instant. Not on: back/forward restore from bfcache, same-page hash or query-only changes (filters, sort, pagination), admin, first load (the hero opening already plays), or when the next page is ready within 120ms (no transition at all).
- Shape: an overlay layer of `void-1000` with the steep cave polygon from `cave-geometry.md` (`polygon(50% 0, 100% var(--s), 100% 100%, 0 100%, 0 var(--s))`). Close phase: the polygon grows from a point at the apex (`polygon(50% 0 x5)`) to full cover (320ms, `--mg-ease-stone`), roof first, walls following, mirroring the hero opening. Open phase: it reverses from the floor up (280ms), revealing the new page. Total at most 600ms; budget typical 450ms.
- Implementation (preferred, no dependency): View Transitions API. `document.startViewTransition()` in the router wrapper; style `::view-transition-old(root)`/`::view-transition-new(root)` with `animation: none; mix-blend-mode: normal`, and animate `::view-transition-new(root)` with `clip-path` from the apex point to the full polygon over `--mg-duration-route-in` + `--mg-duration-route-out`, `--mg-ease-stone`. The old snapshot stays under it. Clip-path animation here is allowed as a single page-level, once-per-navigation exception to rule 1.
- Fallback where the API is missing (Firefox without support): no overlay, instant swap. Do not build a JS clone.
- Reduced motion (`prefers-reduced-motion: reduce`) or `data-saver`/low-end hint: skip `startViewTransition`, swap instantly.
- Focus and a11y: focus moves to `<h1>` after the swap, not after the animation; the overlay is `pointer-events: none` and `aria-hidden`; the live-region title announcement is unchanged. Never block input: a second click cancels the transition (`transition.skipTransition()`).
- Perf: only `clip-path` on one pseudo-element, GPU-composited snapshot; no layout. Must not add CLS: the overlay is out of flow. If INP or LCP of the target page regresses in lab checks, drop to a 200ms opacity cross-fade.
- Acceptance: transition total <= 600ms; skipped for the exclusions above; works with keyboard navigation; with reduced motion nothing animates; Lighthouse CLS unchanged; focus lands on `<h1>`.

### 2. Scroll: weight, not spectacle (storefront)
- Numbered section eyebrows: "01 - Hədiyyə qutuları" style (number, en dash replaced by a short ember triangle marker `10px`, label), set in the existing eyebrow style. Numbers are static text and also real content for screen readers (visible text, not decorative-only).
- Heavy reveal, one shot: section heading block and cards enter with `translate: 0 var(--mg-reveal-distance)` to 0 and `clip-path: inset(0 0 12% 0)` to `inset(0)` (a block rising from below its edge, like stone sliding in), opacity is never below 0.6 (content never looks missing). Duration 700ms (`--mg-duration-reveal` is 900ms for the hero; use 700ms via a `calc` or a new `--mg-duration-stone` if preferred), `--mg-ease-stone`, 60ms stagger, max 4 items per group, plays once per element.
- Trigger: CSS `animation-timeline: view()` with `animation-range: entry 5% entry 45%` where supported; otherwise `IntersectionObserver` (threshold 0.15, one-shot, unobserve after) adding `.is-in`. Resting state without JS/support is the finished state (rule 7): the hidden start state is applied only under `@supports (animation-timeline: view())` or when `.js` is set.
- Sticky and parallax only where cheap: section eyebrow may be `position: sticky` within long listing sections on desktop (>= 1024px); hero depth stays as defined above. No parallax on lists, no scroll-jacking, no snap, no horizontal hijack, scroll speed untouched.
- Header: on scroll down past 120px the header condenses (height change by `transform: translateY` of the top utility row only, no layout shift); returns on scroll up. Reduced motion: no condensing animation, header static.
- Reduced motion: all reveals show the final state at once; sticky eyebrow still works (it is not motion).
- Perf: transform, clip-path (one-shot), opacity; at most 8 elements animating at once; no scroll listeners (use view timelines or one observer).
- Acceptance: no content hidden with JS disabled; CLS 0 from reveals (they use transforms only); reveals do not replay on scroll back; reduced motion shows no movement.

### 3. Hover: underline and torch edge
- Text links (body copy, footer, nav, card titles): an underline drawn as a `::after` 1.5px bar (`currentColor` at rest hidden, `ember-400` on hover) `transform: scaleX(0)` to `scaleX(1)`, `transform-origin: left`, `--mg-duration-underline`, `--mg-ease-stone`. On leave the origin switches to right so the line exits the way it came (use `transition: transform` with `transform-origin` set in the hover and base states). Links inside running text keep a static 1px underline at rest for recognisability (WCAG 1.4.1); the animated bar replaces its colour/thickness on hover.
- Focus: `:focus-visible` shows the existing focus ring instantly plus the full-width underline (no transition). The underline is never the only focus indicator.
- Active states are `:hover`, `:focus-visible`, and none on touch (`@media (hover: hover) and (pointer: fine)` guards hover-only decoration).
- Card lift and edge: product and gift-box cards translate up 4px (`translate: 0 -4px`) with a 1px `ember-400` edge drawn as an `outline`-free inset `box-shadow` fading in (opacity of a pseudo-element, not box-shadow animation) in `--mg-duration-hover`. This sits with the existing window shoulder/push-in; do not add a second lift on windows that already morph (categories): they get only the underline.
- Buttons: hover darkens fill one step (no motion); press `translate: 0 1px` for `--mg-duration-instant`; loading state replaces the label with the static triangular marker and keeps width (no CLS). A "torch edge" on primary buttons: on hover/focus a 2px ember inner top edge fades in (opacity, `--mg-duration-fast`).
- Context extras (pick one per surface, not all): (a) torch-glow edge: a hard-edged ember triangle (flat, no blur/glow, per brand) slides 6px along the card's roof edge on hover; (b) depth shift: the card's echo outline scales 1.02 further on hover (already in window states). Brand rule stays: no glows, no gradients.
- Reduced motion: underline and edge states flip instantly; nothing is lost.
- Perf: transform/opacity only; one hover reveal at a time (existing budget).
- Acceptance: underline direction correct on enter and leave; no underline animation on touch; focus ring never delayed; contrast of ember-400 on the surface >= 3:1 for the bar (non-text) and the label keeps its own AA contrast.

### 4. Custom cursor: recommendation is NO (storefront), NO (admin)
Reasons: touch devices (most MAĞARA traffic) have none; custom cursors hide the system pointer's size and contrast settings and conflict with WCAG 2.2 pointer/target expectations and forced-colors; they add a rAF loop that competes with parallax and reveals (INP); and reading text under a custom blob harms legibility. The owner's hover ideas are fully delivered by section 3 without it.
If the owner insists later (decision to log in DECISIONS.md): desktop only (`(hover: hover) and (pointer: fine)` and not forced-colors, not reduced motion), keep the native cursor visible, add a 10px ember triangle following with `translate` via rAF (lerp 0.2), grows to 28px over `[data-cursor]` targets (large cards), never over text inputs, no custom cursor in admin, checkout or forms, hidden when the pointer leaves the window; budget: 1 rAF loop, <= 40 lines, disabled if frame time > 16ms for 30 frames.

### 5. Admin: restrained subset
- Allowed: the route transition in a reduced form (a 160ms opacity cross-fade of `main` via View Transitions, no cave shape, skipped for in-page tab or filter changes and under reduced motion) and the link/row underline hover from section 3 (underline only; no card lift, no edge, no cursor, no reveals, no sticky eyebrows).
- Existing admin motion (disclosure, drawer, dialog, toast, drag line) is unchanged.
- Acceptance: admin pages have no clip-path animation and no scroll-triggered animation; keyboard focus order unaffected.

### Recommended implementation slices (frontend, MG-098+)
| Slice | Content | Owned area | Depends on |
|---|---|---|---|
| MG-098 | Tokens (`--mg-ease-stone`, route/underline durations, reveal distance), reduced-motion collapse, underline link component/utility, hover guard media queries, admin underline | `tokens.css`, shared styles, link utility | none |
| MG-099 | Card lift/edge, button states, torch edge | storefront card and button components | MG-098 |
| MG-100 | Numbered eyebrows plus heavy one-shot reveal (view timeline + observer fallback), sticky eyebrow, header condense | storefront section primitives, layout header | MG-098 |
| MG-101 | Route transition: View Transitions wrapper in the client router, cave overlay CSS, skip rules, focus handling, admin cross-fade | app shell/router wrapper, global CSS | MG-098 |
| MG-102 (optional) | Custom cursor, only if the owner approves | storefront client component | decision logged |
QA after each slice: reduced-motion e2e (no animations), keyboard focus order, CLS/LCP/INP lab checks, Playwright visual states for hover underline and the transition skip rules.

## Performance budget (summary; full note in `interaction-research.md`)
At most one hover reveal and one window animation at any moment; no new libraries; about 80 lines of vanilla JS for parallax, scrub and peek; transform/opacity only for repeated effects; `will-change` only on hero layers during entrance.
