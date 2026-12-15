# Transaction and query checks

## Avoid read-then-write races

Example for a positive, validated quantity in PostgreSQL:

```sql
UPDATE inventory
SET available = available - $1
WHERE tenant_id = $2 AND sku = $3 AND available >= $1
RETURNING available;
```

Assume a unique `(tenant_id, sku)` and a nonnegative constraint. No returned row means no reservation. Preserve the API's policy for missing versus unavailable products. Do not decrement twice on retry; the reservation ID and inventory mutation belong to the same transaction.

Start with one item and two independent clients. Synchronize them before the update, allow commits and assert one reservation, final stock zero and one corresponding event. A sequential mock cannot demonstrate this. Retry serialization failures from the start of the transaction, with bounded attempts and no irreversible work inside the retry loop.

## Query shape

For a tenant-scoped feed ordered by `(created_at DESC, id DESC)`, evaluate a matching composite index against the actual predicate. Compare plans on both a large tenant and a small one; inspect estimated versus actual rows, sort, reads and latency. Include page two and sparse filters. Account for write overhead and redundant indexes.

`EXPLAIN ANALYZE` executes the statement. Use disposable representative data for mutations. Avoid extrapolating from an empty table.

## Rollback

Test upgrading from a populated previous schema and starting the previous reader against the expanded schema. If later writes cannot be decoded by the old binary, document the last reversible step and a forward recovery plan before cutover.
