---
name: ponytail-review
description: Review a change for complexity, unsafe simplifications or unnecessary work.
---

Follow the normal caller through the changed path. Check data, concurrency, failure handling and tests before suggesting a shorter implementation. Distinguish code that is unnecessary today from code that protects a required invariant. Give the smallest actionable alternative at file:line. Do not request changes based on line count alone.

Compare what callers must now supply, what the code owns and what happens on cancellation or restart. An unused extension point, duplicated conversion or second source of truth can often disappear. Preserve explicit resource cleanup, authorization and compatibility adapters until their responsibilities are accounted for.

Example: consolidating two retry loops can prevent multiplied attempts, but only if the retained layer knows the operation deadline and whether a retry is safe. State the check that would catch a behavior change. Label optional simplifications separately from correctness issues.

Read `GUIDE.md` (section 3. Check before you report) only when a simplification finding is about to be reported; otherwise do not open it.
