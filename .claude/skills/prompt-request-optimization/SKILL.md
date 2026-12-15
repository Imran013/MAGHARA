---
name: prompt-request-optimization
description: Turn an ambiguous or multilingual request into a short, testable task brief.
---

Preserve the original intent, including negatives, examples, cost limits, names and language requirements. For mixed-language requests, keep exact technical identifiers. Translate only when the downstream reader needs it. Distinguish “move” from “copy”, and “support this stack” from “require it”.

Return outcome, constraints and an observable acceptance check. State an assumption only when necessary. Ask one focused question only if the answer materially changes ownership, safety or the deliverable. Do not add a technology choice, new workflow or extra role to an otherwise clear request.

**Example:** “Mobil menyunu düzəlt, desktop eyni qalsın. Açanda bağlama düyməsi görünmür.” → “Keep the mobile menu's close control visible and usable when opened. Preserve desktop behavior. Verify on the failing narrow viewport and one desktop width.” Do not prescribe a CSS framework or turn this into a redesign.

Read the brief back against each original constraint. Preserve user-facing strings exactly and distinguish examples from mandatory formats. Prefer one short actionable paragraph over a long role prompt.
