---
name: systematic-debugging
description: Diagnose an unexpected result or failing test before changing behavior.
---

Capture the failing condition and last known good behavior. Follow the value across boundaries until the first incorrect state is visible. Test one falsifiable hypothesis at a time; fix the cause and rerun the original check. A second failure without new evidence calls for a different hypothesis, not more patches. For asynchronous timeouts see `condition-based-waiting.md`; for deep call chains see `root-cause-tracing.md`.

**Example: the UI reports failure but an order exists.** Correlate one synthetic request with its handler, transaction commit, response and retry. If the original commit preceded the timeout, investigate replay handling. If there is no commit, isolate validation, lock waits and dependency failure. Increasing timeouts will not explain a duplicate.

For intermittent bugs, hold input and version fixed, vary one timing or environment condition, and count failures over comparable runs. Use a barrier for a suspected race. Remove temporary diagnostics, avoid raw payload logs and report the first broken assumption, evidence against the closest alternative and the regression check.

Read `GUIDE.md` (section Phase 1: Root Cause Investigation) only when the root cause is still unknown after a first fix attempt; otherwise do not open it.
