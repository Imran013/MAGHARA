---
name: responsive-design
description: Design or repair a layout across widths, zoom levels and content lengths.
---

Start where the layout first breaks. Prefer intrinsic sizing, wrapping and content-driven breakpoints; use container queries for components whose available width varies independently of the viewport. Check long labels, zoom, overflow and keyboard order at both extremes. See `references/container-queries.md` or `references/fluid-layouts.md` for the relevant pattern.

**Overflow probe:** identify the first child wider than its container. For grid or flex children check intrinsic minimums (`minmax(0, 1fr)` or `min-width: 0`) and wrapping of long tokens. Don't hide document overflow to cover clipped actions. Keep genuinely two-dimensional tables scrollable within a labeled local region.

Test just below and above the failing width, at 320 CSS px where applicable and with enlarged text. Check landscape, a visible keyboard, sticky controls and translated labels. Essential actions must remain reachable without reordering the visual and keyboard sequence.

Read `GUIDE.md` (section Common Issues) only when a layout overflows or breaks at a specific width; otherwise do not open it.
