---
name: find-bugs
description: Review changed code for concrete bugs and regressions.
---

Establish the actual base and relevant working/staged changes. Inspect the changed paths and callers affected by each contract. Trace data, permissions, error paths and prior inputs. Verify a candidate against surrounding guards before reporting it. Return severity, file:line, triggering condition, consequence and a fix. State exactly which diff or subset was reviewed; do not invent a default branch or claim exhaustive coverage.

Prioritize regressions introduced by this change. Compare an old input against both versions. Follow at least one failure after a partial write, a concurrent or repeated call, or a stale client when relevant. Check whether a constraint, transaction or earlier validation already prevents the failure.

**Example:** a new truthiness check replaces a saved zero with a default. Confirm zero is accepted by the caller and the previous version preserved it. Recommend an explicit missing-value check plus a zero-value regression. Omit hypothetical concerns without a reachable trigger. Group duplicate symptoms under one cause.

Read `GUIDE.md` (section Phase 3: Security Checklist) only when a changed file touches auth, input handling or data access; otherwise do not open it.
