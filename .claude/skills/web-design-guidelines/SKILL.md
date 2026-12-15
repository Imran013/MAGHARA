---
name: web-design-guidelines
description: Audit an interface against the pinned Web Interface Guidelines.
---

Inspect the requested screen or files and the relevant sections of `references/command.md`, the locally pinned rule set. Check interaction states, forms, focus, content and layout where applicable. Return actionable findings with file:line or a specific rendered state. Do not fetch remote rules during an audit. Snapshot source and digest are in `GUIDE.md` for maintainers.

Trace the primary action through success, pending and rejection. Compare keyboard, pointer and touch affordances. Check the long-content case before treating spacing as a cosmetic issue. Distinguish a broken interaction from a stylistic preference.

Example finding: “After closing the detail panel, focus jumps to the first row. Return it to the row that opened the panel; test from the third row with Enter and Escape.” Include the actual control and observed result. With source-only access, mark behaviors that still require rendering. If no issues are confirmed, state scope and gaps without generating speculative work.
