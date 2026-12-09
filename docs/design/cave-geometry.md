# Cave geometry (MG-023)

The owner's brief: the cave is a **triangle, not a semicircle**. A full triangle cannot hold a photograph, so wherever an image sits the shape is a **five-sided form derived from the triangle**. This file fixes the shape, its proportions per context and breakpoint, and the supporting triangle devices. Tokens: `--mg-cave-steep`, `--mg-cave-mid`, `--mg-cave-low` in `tokens.css`.

## 1. Options considered

| Option | Vertices | Description | Verdict |
|---|---|---|---|
| Plain triangle | 3 | Apex up, base full width | Used for **decoration only** (the cave-A mouth, list markers, light shafts, editorial mouth). Not for images: a photograph keeps about 50% of its area and the base corners are acute |
| Truncated apex | 4 | Triangle with the tip cut flat (trapezoid) | Rejected: it reads as a lampshade or a mountain, and four sides is not the five the owner asked for |
| Chamfered feet | 5 | Triangle with both base corners bevelled | Rejected: image area is no better than the triangle |
| Regular pentagon | 5 | All sides equal, point up | Rejected: reads as a badge or a baseball plate, and has no flat floor, so objects cannot sit on the ground |
| **Gable pentagon** | **5** | **Triangular roof on a rectangular wall (a truncated base: the triangle's lower part is squared off)** | **Chosen.** Steep roofs read as a cave mouth; the walls and flat floor give the photograph 73-91% of the rectangle; objects stand on a real floor |

Why the gable beats the others for this brand: a cave mouth is a dark triangular opening in a wall of rock. The gable keeps the triangle as the first thing you read (apex centred, roof at 24-54 degrees depending on context) and gives the product a floor. Concentric echoes of the same shape behind it read as depth, which is what a cave is.

## 2. The shape

Five vertices, always in this order, always symmetric about the vertical axis:
```
clip-path: polygon(50% 0, 100% var(--s), 100% 100%, 0 100%, 0 var(--s));
```
`--s` is the **shoulder drop**: how far down (percentage of the window height) the roof meets the side walls. Percentages make the polygon scale with any aspect ratio. Register the property so it can transition:
```
@property --s { syntax: "<percentage>"; inherits: true; initial-value: 38%; }
```
Do not hide the polygon in a `:root` custom property (var() resolves at `:root`, not per element). Never add `border-radius` to a window.

### Presets
| Preset | `--s` | Roof angle at 4:5 (from horizontal) | Image area vs rectangle | Used for |
|---|---|---|---|---|
| steep | 54% (`--mg-cave-steep`) | 53.5 degrees | 73% | Homepage hero window, gift-box detail window, 404 illustration, auth side panel |
| mid | 38% (`--mg-cave-mid`) | 43.5 degrees | 81% | Category entries, gift-box cards |
| low | 18% (`--mg-cave-low`) | 24 degrees | 91% | Product cards (listing, shelf, search, related products), where image area matters most |
At 3:4 the same presets give about 2 degrees steeper roofs. Hover moves the shoulder up by `--mg-cave-hover-delta` (-8% steep to 46%, -10% mid to 28%, -6% low to 12%): the mouth opens wider.

Roof angle formula for any ratio: `atan((s * H) / (W / 2))`.

### Aspect ratios
- Windows: 4:5 (cards, categories, hero). Gift-box detail may use 4:5 as well; do not mix ratios in one row.
- The photograph is supplied as a normal 4:5 rectangle. The pentagon is a CSS crop; the uploaded file is never pre-masked. Keep the subject centred and below the roof line (below `s` percent from the top) so no corner clips it.
- Functional thumbnails (cart lines, builder rows, checkout, admin tables) stay square rectangles: they are controls, not signature moments.

## 3. Per breakpoint

| Breakpoint | Hero window | Categories | Product cards | Gift-box cards | Detail window |
|---|---|---|---|---|---|
| 320-639 | Under the copy, `min(100%, 28rem)`, side padding 11vw so the rings clear the viewport; roof steep | 2 per row, mid | 2 per row, low | 2 per row, mid | `min(100%, 30rem)`, steep |
| 640-1023 | Same, centred under the copy | 4 per row, mid | 3 per row, low | feature row 2 up | same |
| 1024+ | Right 5 of 12 columns, bottom-aligned (bleeds into the hero's bottom border), max 32rem, rings extend about 17% beyond each side | 4 per row, even items offset down 2rem | 3 per row, 4 at 1280+, low | 2 large + list | left 6 of 12 columns, sticky buy panel on the right |
Under 640 the hero window never exceeds 60vh. The rings svg is `overflow: visible` and the hero uses `overflow: clip`, so nothing creates horizontal scroll.

## 4. Depth devices (all built from the same pentagon)

**Echoes (cards).** Two copies of the clip-path shape behind the window, scaled about the base centre (`transform-origin: 50% 100%`): `scale(1.07)` in `cave-800` and `scale(1.14)` in `cave-900`. They are CSS pseudo-elements on the `win-stack` wrapper (`isolation: isolate`, `z-index: -1 / -2`). On hover they scale to 1.12 / 1.24 and the shoulder lifts.

**Rings (hero, gift-box detail).** Three outline polylines, the window polygon scaled 1.08, 1.16, 1.24 about the base centre, stroke 1.5px, `non-scaling-stroke`, colours `cave-600`, `#3a3430`, `cave-700` (fading outward). They are open at the bottom (sides and roof only). Coordinates for a 400 x 500 window, drawn in an svg with `viewBox="-70 -130 540 630"`, placed `left: -17.5%; top: -26%; width: 135%; height: 126%` of the stage with `preserveAspectRatio="none"` (the ratios match exactly):
```
r1: M-16 500 V251.6 L200 -40  L416 251.6 V500
r2: M-32 500 V233.2 L200 -80  L432 233.2 V500
r3: M-48 500 V214.8 L200 -120 L448 214.8 V500
```
(Shoulder at 54% of 500 = 270. Apex y = 500 - 500k. Shoulder y = 500 - 230k. Side x = 200 +/- 200k.)

**Light cone (inside windows without a drawn scene).** A flat `cave-900` triangle behind the object: `polygon(50% 6%, 98% 100%, 2% 100%)`. It makes a placeholder look like an object lit in a cave and keeps black leather separable from `void-1000`.

**Light shaft (all windows).** A translucent triangle over the picture: `polygon(46% 0, 54% 0, 84% 100%, 16% 100%)`, `rgb(236 231 224 / 0.05)` at rest, 0.10-0.12 on hover, shifting up to 5% sideways with the pointer. Hard-edged, flat, no blur and no gradient.

**Layers (hero scene).** Back (rock facets and a lit triangular floor, depth 8), middle (the objects, depth 16), front (dark foreground rocks, depth 30). The shapes are triangles and facets only.

## 5. True triangles (not images)

| Use | Geometry |
|---|---|
| Cave-A mouth | `M30 100 L52 30 L74 100` inside the body `M0 100 L36 0 H68 L104 100` (viewBox 104 x 100) |
| Ember inside the A and editorial mouth | `M40 100 L52 62 L64 100`; editorial: `polygon(50% 0, 100% 100%, 0 100%)` 9rem x 8rem in `void-1000`, ember 2.5rem x 3rem inside |
| Large-link hover marker | `polygon(0 0, 100% 50%, 0 100%)` 0.42em x 0.5em, `ember-400` |
| Status/success marker, frame ticks | `polygon(50% 0, 100% 100%, 0 100%)` 10-11px |
| Builder capacity glyph | The gable pentagon drawn as an svg path (`M42 2 L82 60 V110 H2 V60 Z` in 84 x 112) with one square per slot |
| Strata illustration | The pentagon (`M180 8 L344 250 V472 H16 V250 Z` in 360 x 480) with strata lines under the shoulder |

## 6. Implementation notes

- `clip-path` also clips hit-testing and outlines on the clipped element. Put the link and the focus ring on the **card wrapper** (the mockup uses `.p-card:has(a:focus-visible) { outline }`), never on the clipped window itself.
- Screen readers see the same DOM as without the shape; decorative triangles are `aria-hidden`.
- Any browser that does not support `clip-path` polygons (none in the support matrix) shows a rectangle; `@property` unsupported only means the shoulder snaps instead of morphing.
- Admin image upload previews the 4:5 rectangle with the pentagon overlay for the entry types that use windows (category, gift box, product card).
- Do not use the pentagon for avatars, buttons, chips, inputs, thumbnails, dialogs, or inside admin tables. Do not rotate or invert it. Do not add semicircles or rounded corners anywhere (the only radii are 2, 4 and 8px on controls and dialogs, plus 999px on count badges).
