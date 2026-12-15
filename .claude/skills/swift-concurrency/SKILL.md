---
name: swift-concurrency
description: Swift actor isolation, cancellation and Sendable errors.
---

Check target language mode, default isolation and strict concurrency settings. Trace the value crossing the actor boundary. Keep mutable state with one owner; transfer immutable `Sendable` values. Avoid silencing diagnostics with unchecked conformances.

Prefer structured tasks. Bind view work to `.task(id:)` where appropriate. After suspension, confirm cancellation and identity before publishing UI state. Test a slow first request finishing after a second one and dismissal mid-load.

**Actor reentrancy:** `await` can let another operation change the state you just inspected. For a cache miss, reserve an in-flight operation before suspension, share it by key and clear only the matching reservation. Decide whether cancelling one waiter should cancel work for all.

Handle cancelled searches separately from transport errors. Guard cleanup as well as success so an old task cannot hide a newer spinner. Use controllable continuations instead of sleeps in tests. For task groups and cancellation see `references/tasks.md`.
