---
name: receiving-code-review
description: Resolve review feedback when the suggested change may alter behavior.
---

Restate the concrete concern in terms of behavior, inspect the caller or reproduce it, then fix the proven issue. If the suggestion breaks an existing requirement, show that evidence and propose an alternative. Ask about an ambiguity only if it changes the fix. Rerun the targeted check and report what changed.

Group comments by underlying cause. Address correctness or lost data before style. Check whether the reviewed line still exists and whether other feedback already resolves it. Avoid changing an unrelated contract for a local simplification.

**Example:** a reviewer asks to retry every timeout. Establish whether the operation is read-only, idempotent or an uncertain write. A committed write followed by a lost response needs reconciliation or a stable request key before retries. Demonstrate the relevant failure with a controlled dependency.

For each substantive comment, return the change and evidence or the specific reason it remains open. Use the disagreement examples in `GUIDE.md` only if needed.
