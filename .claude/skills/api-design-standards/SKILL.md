---
name: api-design-standards
description: Design or change an HTTP contract, retry behavior, pagination or streaming endpoint.
---

Start from the existing contract and one caller. Specify method, inputs, response/status, authorization and failure shape. Preserve previously valid requests unless the change explicitly breaks compatibility. Bound queries and payloads; validate fields at the boundary and authorize the individual resource.

- Collections: use a stable ordered key plus a unique tie-breaker. Bind a cursor to its filter/sort and document its expiry. Do not expose internal errors in public responses; use the project's error format (RFC 9457 where adopted).
- Retried writes: an idempotency key is scoped to caller and operation. Persist the fingerprint and result atomically; a different payload with the same key is a conflict. Define concurrency and expiry behavior.
- External calls: set a deadline and retry only safe/idempotent work, with a bounded budget. Streaming: specify partial error, terminal event and cancellation. Verify a real caller, failure path and replay where applicable.

**Two useful probes**

1. With `created DESC, id DESC`, page after the last *returned* pair using a strict lexicographic comparison in that same order. Fetch one extra row to decide whether to emit a cursor. Sorting by timestamp alone loses ties; a cursor from the extra row skips it. Test multiple equal timestamps across pages, insertion ahead of the cursor and a changed filter.
2. Two simultaneous identical requests must not both see “unused” and commit. Establish atomic ownership before the effect. Define the in-flight response, replay the original result after success and distinguish a changed payload. If the effect crosses systems, propagate the key or reconcile uncertain outcomes before retrying.

For asynchronous acceptance, duplicate deliveries, cache freshness or downstream timeouts consult `references/service-boundaries.md`. Return the contract change, compatibility impact and results for one successful and one failed request.
