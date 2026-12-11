# Interaction research: hover reveals, windows and parallax (MG-023)

Owner brief: product cards must animate on hover; show the next image, or open the object (a wallet opens); cave windows must move when the pointer reaches them. "Research interesting applications and apply them."

Method: desk research (sources at the end) plus judgement from MAĞARA's content: leather goods with an inside (wallets, card holders), boxes with contents, watches and belts whose detail matters, a mostly-mobile audience. No analytics exist yet, so every choice below is a proposal to be A/B-checked after launch (see "Measure").

## 1. Patterns considered

| # | Pattern | Evidence / reason | Decision |
|---|---|---|---|
| 1 | Second image on hover (next frame) | Baymard's list-page testing found shoppers screen and identify relevant items more easily when an alternate thumbnail shows on hover, and that most sites do not offer it | **Chosen** (frames) |
| 2 | Scrub through images by pointer position | Extends 1: pointer x selects frame 1/2/3, with tick markers. Shows quantity of images (Baymard: thumbnail count matters) without arrows | **Chosen** (frames, desktop) |
| 3 | The object opens (wallet cover swings, cards and a banknote rise) | Product-specific, and it answers the real question about a wallet: what is inside (slots, size of notes). Only possible because the catalogue is leather goods | **Chosen** (wallets, card holders, passport covers) |
| 4 | Lid lifts, contents rise | Mirrors the box-detail "open" view and the brand promise "see what is inside before you buy" | **Chosen** (gift-box cards) |
| 5 | Pointer parallax / tilt | Gives windows depth and ties to the cave concept; transform-only. Competes with reveals on small cards and can cause discomfort when overdone | **Chosen only for large windows** (hero, gift-box detail): 3 layers, max 30px; **rejected on cards** |
| 6 | Window shoulder morph + echo spread | The mouth opens wider on hover; unique to the cave shape | **Chosen** (all windows, small delta) |
| 7 | Push-in (image scale 1.06-1.10) | Cheap, universal, reinforces the morph | **Chosen** (categories, default for cards with no reveal) |
| 8 | Quick-add / quick-view overlay | Hides price and actions behind hover, covers the image, needs hoverable/dismissible handling (WCAG 1.4.13), and adding from a card skips variant choice | Rejected |
| 9 | Hover zoom / magnifier | Belongs in the product gallery, not the list | Rejected on cards |
| 10 | Video preview on hover | No assets, bandwidth, autoplay concerns | Rejected |
| 11 | Spec text revealed only on hover | Baymard notes secondary specs can live in hover; here the key attribute line is always visible, so nothing important is hover-only | Rejected (attributes stay visible) |
| 12 | Colour swatch swaps the image | Needs variant data and a real picker; the PDP already does it | Deferred (list swatches only if the owner supplies variant images) |
| 13 | Carousel arrows on cards | Arrow targets under 44px, extra tab stops in a grid of 12-24 cards | Rejected |

Addendum (MG-097): further patterns evaluated from the xdragency.az reference (route-change shape loader, weighty scroll reveals, drawn link underline, custom cursor, auto-scrolling card strip). Adopted, adapted or rejected as recorded in `xdragency-notes.md`; specs in `motion.md` "Revision 3".

## 2. What is applied where

| Product type | Reveal | Behaviour |
|---|---|---|
| Wallet, card holder, passport cover, key case with a wallet shape | **Open** | Cover swings on its left hinge (`rotateY` to -180 degrees, perspective 900px) while the whole object slides half its width to stay centred; three cards rise 46% (staggered 70ms) and a banknote lifts; pocket stays in front. 420ms, `--mg-ease-cave` |
| Gift box (cards on the homepage, listing, search) | **Lid lift** | Lid lifts 48 units, rotates -8 degrees about its left-bottom corner; wallet, watch and perfume rise 22-32 units, staggered 60ms |
| Watch, belt, bag, anything with several photos | **Frames** | Pointer x over the image selects frame 1/2/3 (cross-fade 220ms plus 6% horizontal slide); three triangular ticks show position; without pointer movement (keyboard focus) frame 2 shows |
| Everything else | **Push-in** | Image scales 1.06 and the roof lifts |
| Gift-box detail window | Lid nudge + parallax | The lid lifts a few units on hover of the stage; the open/closed toggle is the real control |
All windows: roof shoulder rises (steep 54 to 46%, mid 38 to 28%, low 18 to 12%), echoes spread, light shaft brightens. These are the "cave windows move on hover" behaviour the owner asked for. Hero and gift-box detail also have pointer parallax.

In production, `frames` are the product's real photos 2 and 3 (admin: marked "show on list"; if a product has one photo it uses push-in). `open` and `lid` are illustrated objects in the mockup because real photography does not exist yet; with photography they become **two-frame photographic reveals** (closed photo to open photo) using the frames pattern. The CSS 3D wallet is a motion design to be implemented only if the owner approves it as a permanent illustrated element (see "Open question" below).

## 3. Equivalents: hover must never be the only access

| Context | How the reveal is reached | Notes |
|---|---|---|
| Mouse / pen (`hover: hover`) | `:hover` on the whole card (title and image share one hover state, per Baymard's guidance on list items) | Scrub only for `pointerType` mouse/pen |
| Keyboard | `:focus-within` plays the same state as hover. Frames shows frame 2 (a keyboard user cannot scrub; all photos are in the gallery on the product page). Visible focus ring on the card wrapper | No extra tab stops, no arrows |
| Touch (`hover: none`) | No sticky hover. The reveal plays **once**, 2.2 seconds, when the card is 70% visible for the first time ("peek"). It never loops | Frames beyond the first are not shown; the product page carries every image with swipe |
| Screen readers | The card is one link with the product name; extra frames and objects are `aria-hidden` and carry no information that is not on the product page | Prices, stock, attributes are always in the DOM and visible |
| `prefers-reduced-motion: reduce` | Entrance, parallax, peek and scrubbing are off. Hover/focus still flips to the revealed state **instantly** (durations collapse to 0.01ms), so the information (frame 2, the open wallet) is still available without motion | Tokens in `tokens.css` collapse automatically; JS reads the media query once |
| `?still` query (mockups) | Freezes every animation for deterministic screenshots | Mockup tooling only |

WCAG notes: 1.4.13 (content on hover or focus) concerns **additional content** that appears; these reveals only change the image state and show no new text, so no dismiss/hover/persist behaviour is needed. If a future reveal adds text (for example a "3 rəng" line), it must be dismissible with Escape, hoverable and persistent, or be always visible. 2.1.1 keyboard is met by `:focus-within`. 2.2.2 (pause, stop, hide) is met because nothing runs longer than 2.2 seconds or repeats. 2.3.3 (animation from interactions, AAA) is met by the reduced-motion behaviour.

## 4. Performance budget

- Repeated or hover effects use only `transform`, `translate`, `scale`, `rotate`, `opacity`. Individual-property transforms compose with the `transform` property used for parallax.
- `clip-path` and the `--s` shoulder custom property are the only paint-bound animations, and the budget for them is: the **hero window opens once** (900ms), and **at most one hovered window morphs at a time**. Chrome's own guidance classes clip-based animation as paint-heavy (Chrome developers, "Building performant expand and collapse animations"), which is why it is limited to one element at a time and never used on scroll.
- No layout properties animate in lists (no `width`, `height`, `top`, `padding`, `margin`). The large-link hover shifts text with `translate`, not padding.
- No new libraries. The mockup logic is about 80 lines of vanilla JS: one `pointermove` per parallax stage (rAF-throttled, no layout reads except one `getBoundingClientRect`), one per frame card, one `IntersectionObserver` for touch peeks. No scroll listeners.
- Scroll-linked push-in uses `animation-timeline: view()` as progressive enhancement (Chromium today). Elsewhere it is a plain 1s settle on load. The resting state is always the full, visible picture, so a screenshot or a no-JS render never shows an empty window.
- Images: frame 2 and 3 load lazily on first `pointerenter` or focus (or after idle), at the same size as frame 1; frames are absolutely positioned inside a fixed 4:5 box, so no layout shift.
- Concurrency: at most one hover reveal and one window animation play at any moment.
- Compositing: avoid `will-change` by default; apply it only to the hero layers while their entrance runs and remove it after.

## 5. Measure (after launch)

Compare list-page click-through and add-to-cart rate with reveals on versus off (feature flag per type), and bounce from product lists. If wallets do not outperform plain frames, drop the 3D object and keep two-photo frames.

## 6. Open question for the owner

The mockup draws the wallet and the gift box in CSS and SVG so the idea can be judged now. Real products will be photographed. Decision needed: (a) keep a stylised animated illustration for object-opening reveals, which needs design and motion work per product type, or (b) use two real photos per product (closed and open) with the same timing and the frames pattern. Recommendation: (b) for product cards, with (a) kept only for the homepage gift-box feature where the interaction is the brand moment.

## Sources
- Baymard Institute, "Product lists: display extra product info and images on hover": https://baymard.com/blog/secondary-hover-information
- W3C, Understanding SC 1.4.13 Content on Hover or Focus (WCAG 2.2): https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus
- Chrome for Developers, "Building performant expand and collapse animations": https://developer.chrome.com/blog/performant-expand-and-collapse
