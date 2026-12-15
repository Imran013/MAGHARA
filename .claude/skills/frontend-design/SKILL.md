---
name: frontend-design
description: Choose a visual direction and interaction states for a new or reshaped UI.
---

Use the product, content and existing visual language to choose hierarchy, typography, spacing and a restrained palette. Design around the real data, reading order and main user action. Include empty, loading, error, focus and narrow-screen states where they occur. Inspect a rendered screen at representative widths; correct hierarchy and legibility before decoration. See the matching section of `GUIDE.md` for design critique examples.

**Decide what users compare.** For an operations queue, align status, age and assignee across rows; put actions next to the affected item. For a single decision, emphasize the result and its next action. Repeating every value in a card weakens comparison. Reserve color for meaning and pair it with text or shape.

Populate the view with a long name, zero, missing data and a real outlier. Check that the most important content is visible before scrolling, primary and destructive controls remain distinct, and changing data does not shift the target under the pointer. If delivering a spec, name the tokens, breakpoints and state transitions the implementer needs.
