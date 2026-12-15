---
name: test-driven-development
description: Specify changed behavior with a failing test and verify the failure is meaningful.
---

Write the smallest test for the acceptance condition. Run it and confirm it fails because the behavior is missing, not because setup is broken. Implement the fix, run the same test, then check the affected suite. Refactor only while green. If a test already passes before the fix, choose a better case. For misleading mocks or brittle assertions see `writing-good-tests.md`.

**Choose the cheapest credible boundary.** Use a unit test for pure rules, the real router for status and serialization, and a disposable database for isolation or constraints. Control clocks, identifiers and scheduling rather than sleeping.

Example: after a duplicate submission, assert both responses refer to one resource and only one committed row exists. A spy asserting one call to a helper would pass even if that helper wrote twice. Add a changed-payload case if conflicts are part of the contract.

Keep fixtures small and independent of execution order. When the original failure cannot be reproduced, label the new test as coverage rather than claiming a demonstrated regression.

Read `GUIDE.md` (section Good Tests) only when a new test for a bug fix or changed behavior is hard to make meaningful; otherwise do not open it.
