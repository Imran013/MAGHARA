---
name: webapp-testing
description: Verify a local web flow with browser interactions, screenshots or console evidence.
---

Use the project's existing browser harness. Exercise the requested user flow using roles or labels, wait for the observable ready state, and assert the actual result. Capture the smallest relevant failure evidence and close only processes you started. If a local server lifecycle helper is needed, see `scripts/with_server.py --help` (path relative to this skill); the original Python examples are in `examples/`.

**Persistence example:** choose a non-default value, save, then reload or reopen the project and verify that exact value. A toast can appear before the write finishes. Simulate a rejected save in an isolated fixture: check that the previous persisted value remains, input is recoverable and retry works once.

For a dynamic list, select by stable identity rather than `nth()` or a sleep. Capture relevant console and network failures without logging sensitive bodies. Check a narrow viewport and keyboard path when controls move. Distinguish mocked behavior from a real backend round trip.

Read `GUIDE.md` (section Decision Tree: Choosing Your Approach) only when choosing between static, dynamic or server-backed browser tests; otherwise do not open it.
