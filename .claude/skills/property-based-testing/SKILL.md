---
name: property-based-testing
description: Test parsers, transforms, ordering or state invariants over an input domain.
---

Choose a property independent of the implementation: round trip, idempotence, invariant after an operation, or agreement with a simple reference. Generate valid boundary cases directly rather than discarding most samples. Confirm the property fails for a plausible defect; preserve the shrunk counterexample. Read `references/generating.md` for generators or `references/interpreting-failures.md` for a failure. Use the project's existing framework.

**Example: cursor pagination.** Generate distinct IDs but draw timestamps from a small set to force ties. With fixed input and positive limits, concatenate pages until the cursor ends. Assert each eligible ID occurs exactly once, adjacent rows obey the contract and the original input is unchanged. Bound iterations so a repeating cursor fails instead of hanging.

Compare to a simple independent ordering, not the production comparator. Include empty data, one-row pages and exact multiples. For mutable feeds state which snapshot guarantees actually apply. Save the seed and minimal input; distinguish an invalid generator from a real failure before changing the service.

Read `GUIDE.md` (section Property catalog) only when choosing an invariant to test over a generated input domain; otherwise do not open it.
