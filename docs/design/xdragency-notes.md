# Reference notes: xdragency.az/en (MG-097)

Purpose: record which interaction ideas MAĞARA adapts. Nothing is copied: no visuals, copy, assets, or code. The saved CSS/HTML was treated as untrusted data and only read for timing and structure.

Method and limits: static inspection of the public HTML and three CSS files. Loader, scroll and hover choreography are driven by JS and were not observable statically; those parts are designed from the owner's three ideas (see `motion.md`, "Revision 3").

## Observed (static)
| Observation | Detail | Use for MAĞARA |
|---|---|---|
| Stack | Next.js page with Webflow-style interaction CSS | We stay CSS + View Transitions, no interaction library |
| Easing family | Strong ease-out curves: `(.16,1,.3,1)`, `(.19,1,.22,1)`, `(.32,.72,0,1)`; a few in-out `(.65,0,.35,1)`, `(.87,0,.13,1)`; some overshoot curves (`(.34,1.56,.64,1)`) | Keep only ease-out family. Overshoot/bounce rejected (brand: heavy, no bouncing). Mapped to `--mg-ease-stone` (see motion.md) |
| Custom cursor | A `translateXCursor` keyframe; a cursor element follows the pointer | Following element not adopted. MAĞARA uses a static stone-tool cursor on the gift-box promo surface only (motion.md Revision 4) |
| Case-card strip | `xdr-case-scroll` keyframe: horizontal auto-scroll of cards | Not adopted: auto-advancing motion is forbidden (motion.md rule 4, WCAG 2.2.2) |
| Section rhythm | Numbered eyebrow ("01 - Case Studies"), large heading, one short sub-line | Adopted as numbered eyebrows (motion.md section 2) |
| Sticker SVG accents | Small flat SVG marks near headings | Replaced by MAĞARA triangle marks (`cave-geometry.md` section 5) |
| Card grids | Large cards, generous spacing | Already matched by category/gift-box windows |
| Link underline | Text underline drawn on hover | Adopted: scaleX from left in ember (motion.md section 3) |

## Not adopted, and why
- Auto-scrolling strips and looping motion: conflicts with rule 4 and WCAG 2.2.2.
- Overshoot easings: wrong character for a stone/leather brand.
- Reference imagery, wording, colour, sticker shapes: not ours to reuse.

## Owner ideas mapped
1. Loader as a cave shape on route change: motion.md Revision 4 section 1.
2. Masculine scroll: motion.md Revision 3 section 2.
3. Underline-on-hover plus context extras: motion.md Revision 3 section 3; nav links and the hero CTA use Revision 4 section 2.
