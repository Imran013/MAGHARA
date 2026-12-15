# Service boundaries: choose the failure you must survive

## Retry after an unknown outcome

Example: the server commits an order, but the connection closes before the response.

| Incoming request | Expected behavior |
|---|---|
| First authorized request | Reserve the operation key and persist the order and replay result together. |
| Same scope, key and normalized request | Return the documented replay response, with the original order ID. |
| Same scope and key, different request | Explicit conflict, no second order. |
| Concurrent request before commit | Wait within a deadline or return the documented in-progress status. |
| Another account using the same key | Authorize independently. Never return another account's cached response. |

Use a uniqueness constraint scoped to tenant, caller, operation and key as applicable. Define how long a retry is supported. Never treat a process-local map as a cross-instance lock.

## Jobs and webhooks

When a state change and notification must survive a crash, store an outbox event in the same transaction. Use a stable event ID. The dispatcher can send twice if it stops after delivery but before marking success. Deduplicate at the consumer in the transaction that applies the effect, or forward the ID to a provider supporting idempotency.

Exercise: stop after commit, after publish and before acknowledgment. Restart. Assert one durable effect, not one handler invocation. Cap attempts, classify permanent failures separately and preserve a replayable failure record without the raw payload. For out-of-order deliveries compare entity versions rather than arrival time.

## Cache and access changes

For a filtered collection, vary the key by authorization scope, normalized filters, sort and page. Test a warmed cache with a second authorized user who can see fewer rows. Invalidate only after commit. A slow read can repopulate an invalidated key; use versioned keys or a freshness bound where that race matters. Do not cache private errors as public responses.

## Dependency budget

Allocate downstream time from the remaining caller deadline, including backoff. A timeout is an unknown outcome, not proof of failure. Avoid nested retry loops. Simulate a slow dependency and a permanent validation failure; verify cancellation, bounded attempts and the error returned to the caller.
