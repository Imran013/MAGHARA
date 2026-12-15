---
name: accessibility
description: Audit keyboard, focus, naming, contrast and assistive-technology behavior.
---

Test the changed flow with keyboard alone: tab order, activation, visible focus, escape and focus return. Inspect accessible names, roles, states, error associations, reflow and contrast. Native controls first. Automated checks miss interaction failures: report the exact state, observed barrier and manual result. For a specific pattern consult `references/A11Y-PATTERNS.md`; use `references/WCAG.md` for criterion mappings.

**Dialog probe:** open from a named control. Verify focus enters at a sensible point, background controls cannot be activated, Tab and Shift+Tab stay inside a modal, and dismissing restores focus. If the opener was deleted, choose the next logical target rather than the document body.

For forms, trigger an error, confirm the message identifies the field and persists long enough to act on, then correct it without losing unrelated values. Test status changes without relying on color alone. On native mobile inspect the accessibility tree, reading order, enlarged text and platform announcements. Report simulated checks separately from actual VoiceOver or TalkBack use.

Read `GUIDE.md` (section Keyboard accessible 2.1 or Focus visible 2.4.7) only when a keyboard or focus defect is in question; otherwise do not open it.
