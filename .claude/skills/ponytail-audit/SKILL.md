---
name: ponytail-audit
description: Audit a whole repository for high-impact defects, fragility or removable complexity.
---

Map entry points and boundaries before sampling hot paths and failure paths. Prioritize concrete bugs, unsafe defaults, untested high-impact behavior and expensive work. Verify reachability and actual callers before suggesting removal. Rank findings with path, consequence and a smaller alternative; distinguish inspected from uninspected areas. Audit only, unless changes were requested.

Start with one important workflow from input to durable result. Mark where policy, retries, caching or cleanup are repeated. Two similar checks may protect different boundaries; establish that their guarantees and callers overlap before recommending consolidation.

Example: a module with no static imports might be loaded by a CLI entry point, plugin registry or build step. Check those before calling it dead. Report evidence and confidence separately from expected savings. When coverage is partial, identify the highest-risk unexamined path.

Read `GUIDE.md` (section 2. Look for) only when running a whole-repository audit for defects or removable complexity; otherwise do not open it.
