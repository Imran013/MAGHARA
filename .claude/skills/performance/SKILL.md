---
name: performance
description: Measure and improve a slow web load, asset path or interaction.
---

Choose a user action and reproducible baseline. Use traces or field evidence to identify the dominant network, rendering or main-thread cost. Make one targeted change, then repeat the same measurement and check other device classes. Separate field from lab evidence; avoid speculative optimizations. Measurement setup: `references/MEASUREMENT.md`; field instrumentation: `references/RUM.md`.

**Example: slow search.** Measure keystroke to usable results, not just server response time. Split debounce, queueing, request, parsing and paint. If the API returns quickly but thousands of rows render, reduce work in the visible list before adding cache infrastructure. If the same request repeats, inspect invalidation and duplicate subscriptions.

Use a production-like build with fixed data. Include cold and warm runs when caching changes. Recheck ordering, stale responses and accessibility after optimization. Report absolute time saved and the test conditions, not just a percentage.

Read `GUIDE.md` (section Critical rendering path or Runtime performance) only when a measured slow load or janky interaction needs a fix; otherwise do not open it.
