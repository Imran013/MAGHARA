# Motion

Principle: motion explains a change the user caused, or marks one memorable moment. No scroll-triggered fade-up on sections, no hover lifts on every card, no looping or pulsing elements.

Tokens: durations `--mg-duration-*`, easings `--mg-ease-*` (see `tokens.css`).

## Rules
1. Animate only `transform`, `opacity`, `clip-path`, and `grid-template-rows`/`height` for disclosures. Never layout properties that cause reflow in lists.
2. Response to input starts within 100ms. Hover/press: `--mg-duration-fast`. Opening/closing panels: `--mg-duration-base`. Drawers/dialogs: `--mg-duration-slow`. Exits are about 60% of entry duration, ease-exit.
3. `prefers-reduced-motion: reduce`: tokens collapse to ~0ms (done in `tokens.css`); additionally replace the hero arch reveal with the final state, disable parallax (none specified), and use opacity-only cross-fades for route changes. No information is conveyed by motion alone.
4. Nothing animates continuously. Loading uses a static skeleton plus a single opacity shimmer at most 1.2s per cycle (stopped under reduced motion; skeleton stays).
5. Focus changes are never animated away; focus rings appear instantly.

## The one orchestrated moment: hero arch reveal
- Where: homepage hero, first visit per session only (store a session flag; skip on subsequent route returns).
- What: the arched hero image is revealed by `clip-path: inset(100% 0 0 0 round 999px 999px 0 0)` to `inset(0)` over `--mg-duration-reveal` (720ms), `--mg-ease-settle`, while the headline is already visible (never hide text; content is readable at t=0). Image has `fetchpriority="high"`; reveal starts when decoded to avoid LCP delay (the image is in the DOM and painted at final state if JS has not started the animation within 300ms).
- Reduced motion or no JS: final state immediately.

## Functional motion (answers an action)
| Interaction | Behaviour | Duration / ease |
|---|---|---|
| Add to cart | Button label swaps to "Əlavə olundu" with check icon; header cart count increments with a 1-step vertical roll; mini-cart drawer does NOT auto-open on mobile, opens on desktop | fast / settle |
| Drawer (mini-cart, mobile nav, filters) | Slide from edge 100% -> 0, scrim fades; focus moves into drawer | slow / settle; exit fast |
| Dialog | Fade + 8px rise; scrim fade | base |
| Accordion/disclosure | Height/`grid-template-rows` expand, chevron rotates 180deg | base / standard |
| Gallery image change | 140ms cross-fade; no sliding carousel autoplay (autoplay is forbidden) | fast |
| Box builder: item added | Item thumbnail moves into its layer slot (translate from the item to the slot, max 360ms); layer count updates; screen-reader live region announces | slow / settle |
| Filter apply | Results fade to 0.5 opacity while loading, then swap; result count in live region | fast |
| Toasts | Slide 16px + fade; auto-dismiss 6s unless it contains an action (then persist until dismissed); pausable on hover/focus | base |
| Form errors | Instant; focus moves to first invalid field or error summary; no shake | none |
| Checkout step change | Content swaps without slide; focus moves to the step heading; progress marker updates | none/fast |

## Page transitions
Cross-document or client routing: no animated transitions; scroll to top and move focus to `<h1>` (or `main`) on route change; announce the new page title in a polite live region.

## Admin
Same tokens; only disclosure, drawer, dialog, toast, and row-reorder motion. Drag reordering shows a 2px ember insertion line; reduced motion moves the item without animation. Every drag has a keyboard and button alternative (WCAG 2.5.7).
