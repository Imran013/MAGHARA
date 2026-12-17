# Motion (revisions 2-4)

Current storefront route transition, pointer cursor and nav-link impact effect: "Revision 4" at the end. It wins over any earlier text.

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
Superseded by "Revision 4" section 1 below (cave curtain). Unchanged: scroll to top and move focus to `<h1>` (or `main`) on route change; announce the new page title in a polite live region. No motion is required to use the UI.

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

### 1. Route transition (SUPERSEDED)
Superseded by Revision 4 section 1. Do not implement the View Transitions cave-mouth wipe or its 120ms skip on the storefront.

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
- Partly superseded: the header nav, mobile menu nav and hero secondary CTA use the earth impact of Revision 4 section 2 instead of this underline. Everything else here stands.
- Text links (body copy, footer, nav, card titles): an underline drawn as a `::after` 1.5px bar (`currentColor` at rest hidden, `ember-400` on hover) `transform: scaleX(0)` to `scaleX(1)`, `transform-origin: left`, `--mg-duration-underline`, `--mg-ease-stone`. On leave the origin switches to right so the line exits the way it came (use `transition: transform` with `transform-origin` set in the hover and base states). Links inside running text keep a static 1px underline at rest for recognisability (WCAG 1.4.1); the animated bar replaces its colour/thickness on hover.
- Focus: `:focus-visible` shows the existing focus ring instantly plus the full-width underline (no transition). The underline is never the only focus indicator.
- Active states are `:hover`, `:focus-visible`, and none on touch (`@media (hover: hover) and (pointer: fine)` guards hover-only decoration).
- Card lift and edge: product and gift-box cards translate up 4px (`translate: 0 -4px`) with a 1px `ember-400` edge drawn as an `outline`-free inset `box-shadow` fading in (opacity of a pseudo-element, not box-shadow animation) in `--mg-duration-hover`. This sits with the existing window shoulder/push-in; do not add a second lift on windows that already morph (categories): they get only the underline.
- Buttons: hover darkens fill one step (no motion); press `translate: 0 1px` for `--mg-duration-instant`; loading state replaces the label with the static triangular marker and keeps width (no CLS). A "torch edge" on primary buttons: on hover/focus a 2px ember inner top edge fades in (opacity, `--mg-duration-fast`).
- Context extras (pick one per surface, not all): (a) torch-glow edge: a hard-edged ember triangle (flat, no blur/glow, per brand) slides 6px along the card's roof edge on hover; (b) depth shift: the card's echo outline scales 1.02 further on hover (already in window states). Brand rule stays: no glows, no gradients.
- Reduced motion: underline and edge states flip instantly; nothing is lost.
- Perf: transform/opacity only; one hover reveal at a time (existing budget).
- Acceptance: underline direction correct on enter and leave; no underline animation on touch; focus ring never delayed; contrast of ember-400 on the surface >= 3:1 for the bar (non-text) and the label keeps its own AA contrast.

### 4. Custom cursor (SUPERSEDED)
Superseded by Revision 4 section 3: the owner decided yes, for the gift-box promo surface only. No following triangle and no rAF loop. Everywhere else, including admin, the system cursor stays.

### 5. Admin: restrained subset
- Allowed: an admin-only route cross-fade (a 160ms opacity cross-fade of `main` via View Transitions, no cave shape, skipped for in-page tab or filter changes and under reduced motion) and the link/row underline hover from section 3 (underline only; no card lift, no edge, no cursor, no reveals, no sticky eyebrows).
- Existing admin motion (disclosure, drawer, dialog, toast, drag line) is unchanged.
- Acceptance: admin pages have no clip-path animation and no scroll-triggered animation; keyboard focus order unaffected.

### Recommended implementation slices (frontend, MG-098+)
| Slice | Content | Owned area | Depends on |
|---|---|---|---|
| MG-098 | Tokens (`--mg-ease-stone`, route/underline durations, reveal distance), reduced-motion collapse, underline link component/utility, hover guard media queries, admin underline | `tokens.css`, shared styles, link utility | none |
| MG-099 | Card lift/edge, button states, torch edge | storefront card and button components | MG-098 |
| MG-100 | Numbered eyebrows plus heavy one-shot reveal (view timeline + observer fallback), sticky eyebrow, header condense | storefront section primitives, layout header | MG-098 |
| MG-101 | Admin route cross-fade only (storefront part superseded by Revision 4) | admin shell | MG-098 |
| MG-102 | Superseded by Revision 4 section 3 | none | none |
QA after each slice: reduced-motion e2e (no animations), keyboard focus order, CLS/LCP/INP lab checks, Playwright visual states for hover underline and the transition skip rules.

## Performance budget (summary; full note in `interaction-research.md`)
At most one hover reveal and one window animation at any moment; no new libraries; about 80 lines of vanilla JS for parallax, scrub and peek; transform/opacity only for repeated effects; `will-change` only on hero layers during entrance.

## Revision 4 (MG-107): cave curtain, earth impact, stone tool cursor
Storefront only. Owner brief: `magara-animasiya-promptu.md`. No new tokens, libraries or XDR assets. The XDR site informs transition rhythm only (`xdragency-notes.md`).

### 0. Live today versus mockup only
| Item | Live | Mockup or spec only |
|---|---|---|
| Cave drawing | `CaveA` and `Wordmark` (`Wordmark.tsx`) | Gable window, rings, echoes (`cave-geometry.md`) |
| Homepage hero | Heading, lead, two CTAs. No window, no opening animation | Hero cave window and opening |
| Gift-box promo surface | None | "Hazır hədiyyə qutuları" section in `mockups/index.html` |
| Underlines | Header nav: 2px bottom border on hover and current page. Footer and some auth links: `mg-link-nav`. Hero `.tertiary`: text underline | |
| Route transition, custom cursor, focus to `<h1>` on route change | Not implemented | Specified |
| Pages behind the nav links | Not built; they land on the 404 page | |

### 1. Cave curtain (route transition)

**Look.** A rock slab with a gable leading edge (the cave pentagon) rises from below, covers the screen, then sinks back down to reveal the new page.
- Root: `position: fixed; inset: 0; z-index: var(--mg-z-toast); overflow: hidden; pointer-events: none; visibility: hidden` at idle. `aria-hidden="true"`, no focusable content.
- Slab: height `calc(100lvh + G)`, `G = min(28vw, 14rem)`, `top: 0`, fill `--mg-cave-900`, `clip-path: polygon(50% 0, 100% G, 100% 100%, 0 100%, 0 G)` (static, never animated). A `--mg-cave-800` echo of the same shape leads it by 12px.
- Positions: idle `translateY(100lvh)`; covered `translateY(calc(-1 * G))`.
- Centre (does not move with the slab): the cave model above the wordmark, gap `--mg-space-4`. Model width `min(clamp(10.5rem, 42vw, 15rem), 38vh)` (MG-142, 1.5x). Wordmark is the existing `<Wordmark />` at `clamp(2.5rem, 12vw, 3rem)`.
```
<svg viewBox="-48 -120 496 620" aria-hidden="true" focusable="false">
  <g fill="none" stroke-width="1.5">
    <path vector-effect="non-scaling-stroke" stroke="var(--mg-stone-500)" d="M-16 500V251.6L200 -40L416 251.6V500"/>
    <path vector-effect="non-scaling-stroke" stroke="var(--mg-cave-600)" d="M-32 500V233.2L200 -80L432 233.2V500"/>
    <path vector-effect="non-scaling-stroke" stroke="var(--mg-cave-700)" d="M-48 500V214.8L200 -120L448 214.8V500"/>
  </g>
  <path fill="var(--mg-void-1000)" d="M0 500V270L200 0L400 270V500Z"/>
  <path fill="var(--mg-ember-400)" d="M130 500L200 360L270 500Z"/>
</svg>
```

**Timing** (CSS transitions, so an interrupted phase reverses from where it is):
| Phase | Change | Timing |
|---|---|---|
| Closing | Slab to covered | 600ms (`--curtain-down`, local to the curtain; MG-142), `--mg-ease-stone` |
| Closing, centre art | Opacity 0 to 1 | `--mg-duration-fast`, delay `--mg-duration-instant` |
| Opening | Slab to idle | 600ms (`--curtain-up`), `--mg-ease-stone` |
| Opening, centre art | Opacity 1 to 0 | `--mg-duration-instant` |

- Navigation starts at once; never `preventDefault` or hold the router.
- Opening starts when the new pathname has committed AND 720ms have passed since closing began (600ms drop plus a 120ms hold), so the cover is fully seen before it rises. No other logo hold.
- Hard cap (unchanged at 1200ms): if nothing has committed 1200ms after closing began, open anyway and show the old page.

**Trigger.** A client-side `push` from a storefront page to a different pathname (header, mobile menu, footer, wordmark, in-content and CTA links). Recommended single hook: `onRouterTransitionStart(url, navigationType)` in a new `src/instrumentation-client.ts`, acting only on `push`. Compare `new URL(url, location.href).pathname` with `location.pathname`.

**Never triggers:** first load or reload; `#` or query-only changes; current-page link; modifier or middle click; `target="_blank"`; `download`; external links; plain `<a>` document loads (language switcher, skip link); `replace` (all current storefront redirects use it); back/forward (`traverse`); returning to the tab; admin.

**Off entirely:** `prefers-reduced-motion: reduce`, `forced-colors: active`, or `navigator.connection.saveData`. The page swaps with no overlay.

**Never stuck:**
| Case | Behaviour |
|---|---|
| New push while closing or covered | Keep the curtain; do not restart it or extend the 1200ms cap |
| New push while opening | Close again from the current position, with a new cap |
| Push back to the current pathname while one is pending | Open at once |
| `Tab` or `Escape` pressed | Open at once; navigation continues (focus is never left hidden, WCAG 2.4.11) |
| `traverse`, or `pageshow` with `persisted` | Reset to idle without animation |
| 404 or route error boundary | A committed page like any other: open |
| Failed fetch with a hard reload | The new document has no curtain |
| Script fault | CSS failsafe: a zero-duration animation delayed 3s sets `visibility: hidden` on non-idle states |

**Slow page (also under reduced motion).** If nothing has committed at 1200ms, show a static 2px `--mg-ember-400` line across the top of the viewport (`aria-hidden`, no looping) and put az "Səhifə yüklənir…" / en "Loading page…" (`common.pageLoading`) into an always-mounted, visually hidden `role="status"`. Clear both on commit, `traverse`, or after 10s. No second curtain. No separate error or empty state.

**Focus and history.** The curtain adds no focus stop and does not move, trap or delay focus, set `inert`, lock scroll or touch history. The focus and announcement rule under "Page transitions" is separate and unchanged.

**No double entrance.** The curtain never runs on first load. A cave opening (homepage hero, gift-box detail) plays only on a full document load; after any client-side navigation the window shows its final state. The hero opening is not live yet; apply this when it is built.

**Mounting.** In `src/app/[locale]/layout.tsx`, not `StorefrontShell`: each page renders its own shell, so a curtain there would remount mid-transition. Drive state with `data-*` attributes; the CSP blocks inline `style` attributes.

### 2. Earth and impact (nav links and text CTA)

**Applies to:** the four header nav links, the same four in the mobile menu, and the hero secondary CTA ("Qutulara bax").
**Does not apply to:** filled buttons (`.primary`), wordmark, language switcher, menu button, skip link, footer, auth, 404 and prose links, admin. These keep their current treatment.

**Structure.** Wrap only the label: `<span class="mg-earth">label + two SVGs</span>`, `inline-block; position: relative`. SVGs are `aria-hidden`, `focusable="false"`, `pointer-events: none`, absolute at `top: calc(100% - 1px)`, 10px high. The text never moves and no box changes size. On full-width mobile rows the soil is as wide as the word, not the row.
```
<!-- soil: width 100% of the label -->
<svg class="mg-earth__soil" viewBox="0 0 120 10" preserveAspectRatio="none">
  <path fill="var(--mg-stone-500)" d="M0 3L9 1.5L22 2.5L37 1L52 2L68 1L83 2.5L97 1.2L111 2.4L120 2L117 7L104 8.6L88 7.8L72 9.4L55 8.4L39 9.6L23 8L8 8.8L3 7Z"/>
</svg>
<!-- impact: 56 x 10px, centred, over the soil -->
<svg class="mg-earth__impact" viewBox="0 0 56 10" width="56" height="10">
  <path class="dent" fill="var(--mg-bg)" d="M18 0H38L33 3.5L28 5L23 3.5Z"/>
  <path class="crack" fill="var(--mg-bg)" d="M28 4L23 6.6L18.5 5.8L11 8.2L18.8 7L23.2 8L28 6.6Z"/>
  <path class="crack" fill="var(--mg-bg)" d="M28 4L32 6.8L38 5.8L43 8L53 8.4L42.6 9.4L37.6 7.2L32 8.6L28 6.6Z"/>
</svg>
```

**Sequence on hover** (380ms, once, then still):
| Start | Change | Timing |
|---|---|---|
| 0 | Soil: opacity 0 to 1, `scaleX(.7)` to 1 from centre | `--mg-duration-instant`, `--mg-ease-settle` |
| `--mg-duration-instant` | Impact: both SVGs `translateY(0)` to `2px` and stay; dent `scaleY(0)` to 1 from its top | `--mg-duration-instant`, `--mg-ease-exit` |
| 2 x `--mg-duration-instant` | Two unequal cracks `scaleX(0)` to 1 from `28px 5px` (`transform-box: view-box`) | `--mg-duration-base`, `--mg-ease-stone` |

No stone is drawn, nothing shakes or bounces. Cracks and dent are invisible at rest.

**States**
| State | Behaviour |
|---|---|
| Rest | Nothing. Current page keeps its ember bottom border; the hero CTA keeps its 1px underline |
| Hover (`(hover: hover) and (pointer: fine)` only) | Sequence above |
| Pointer leaves | Everything returns together, `--mg-duration-fast`, `--mg-ease-exit`; next hover replays |
| `:focus-visible` | Final state at once, no transition, plus the existing 3px focus ring |
| Touch | No effect and no hover style; first tap navigates |
| Reduced motion | Final state at once on hover and focus: static soil and cracks, no impact movement |
| Forced colours | SVGs hidden; keep a system underline on hover and focus |

**One effect at a time.** Remove the header `.list a:hover` border. Whenever the earth shows (hover or focus), the current-page border and the CTA underline turn transparent; remove the `.tertiary:hover` thickening. Do not combine with `mg-link` or `mg-link-nav`. Rule 6 (touch peek) does not apply.

### 3. Stone hand-tool cursor

**Target.** No gift-box promo surface is live, so this is TEMPORARY: the hero `/hediyye-qutulari` CTA (`.tertiary` in `src/app/[locale]/page.tsx`) and, from MG-142, the desktop header nav tabs (`.list a` in `SiteHeader.module.css`, own copy of the asset; fine pointers only). From MG-143 the footer link columns (`.cols a` in `SiteFooter.module.css`) use it too, same media guard. Record this in the handoff. When a real promo surface is built, move the cursor to it (the surface and its own links) and remove it from the CTA. **Amended 2026-12-17 (MG-225, owner decision, permanent):** the cursor also sits on the hero cave stage (`.stage` in `HeroWindow.module.css`; fallback `default`, the cave is decorative) and on the wordmark home link (`.wm` in `Wordmark.module.css`; fallback `pointer`), same media guard. Never on the hero text column, mobile menus, or category and product cards.

**Cave parallax (MG-225, Revision 4 list):** on fine pointers with motion allowed, pointer position over the cave stage sets `--px`/`--py` (-1..1, one write per frame, reset on leave). Outer ring moves up to 6px and inner ring 4px against the pointer, the light cone up to 10px toward it; `translate` only, 220ms `--mg-ease-stone`. Static under reduced motion and on touch. See `hero-cave.md` section 3.

**Asset.** `src/app/[locale]/stone-tool.svg`: a rough pointed stone head with a short bound handle. Colours are literal because a cursor image cannot read CSS variables.
```
<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <g fill="none" stroke="#ece7e0" stroke-width="3" stroke-linejoin="round">
    <path d="M14 17L18 13L29.5 25L25 29.5Z"/>
    <path d="M3 3L12 5L18 4L22 10L19 17L12 19L6 13Z"/>
  </g>
  <path fill="#4a433d" d="M14 17L18 13L29.5 25L25 29.5Z"/>
  <path fill="#b9382a" d="M16.2 19.5L20.3 15.4L22.1 17.3L18 21.5Z"/>
  <path fill="#7b7268" d="M3 3L12 5L18 4L22 10L19 17L12 19L6 13Z"/>
  <path fill="#aca59b" d="M12 5L18 4L22 10L13 11Z"/>
  <path fill="#4a433d" d="M13 11L22 10L19 17L12 19Z"/>
</svg>
```
**Hotspot: `2 2`.** Measured from the geometry, not from a rendered browser: the tip vertex is `(3,3)` and the 3px round-join outline reaches `(1.94,1.94)` along the diagonal. Confirm with an enlarged render and a click test.

```
@media (hover: hover) and (pointer: fine) and (forced-colors: none) {
  .tertiary { cursor: url('./stone-tool.svg') 2 2, pointer; }
}
```
- Put the rule on the link itself (the browser's own link cursor overrides an inherited one). Leaving it restores the normal cursor. No JS, no overlay element.
- Bundled asset URL (CSP `img-src 'self'`). Keep it 32 x 32; larger cursors are unreliable near window edges.
- Touch and keyboard: no change; nothing depends on the cursor. Reduced motion: stays (it does not move).
- Hovering this CTA also plays the earth impact. That is intended: tool above, ground below.
- Accepted trade-off: inside this one target it replaces a user's enlarged system pointer.

### 4. Implementation targets and checks
| File | Change |
|---|---|
| `src/components/layout/RouteCurtain.tsx` + `.module.css` (new) | Overlay, state, cap, slow-page status |
| `src/instrumentation-client.ts` (new) | `onRouterTransitionStart` hands `push`/`traverse` to the curtain |
| `src/app/[locale]/layout.tsx` | Mount the curtain |
| `src/messages/az.json`, `en.json` | `common.pageLoading` |
| `src/components/layout/EarthLabel.tsx` (new), `src/styles/base.css` | `mg-earth` markup and states |
| `SiteHeader.tsx`, `SiteHeader.module.css` | Wrap both nav label sets; replace hover border |
| `src/app/[locale]/page.tsx`, `page.module.css`, `stone-tool.svg` (new) | Wrap CTA label, underline swap, cursor |

`Wordmark.tsx`, `NavLink.tsx`, `StorefrontShell.tsx`, tokens and admin need no change. Focus order is unchanged because no focusable element is added.

Check: one internal transition on a fast and a throttled network; rapid clicks, back, `Tab` and `Escape` leave no overlay; hash, new-tab and language links show none; reduced motion shows no overlay or impact; no layout shift or horizontal overflow at 320, 375, 768, 1024 and 1440px; one tap navigates on touch; header and CTA never show underline and earth together; cursor appears only on the named target and the hotspot clicks at the tip.
