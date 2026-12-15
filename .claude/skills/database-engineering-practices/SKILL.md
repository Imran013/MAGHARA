---
name: database-engineering-practices
description: Change data invariants, migrations, query plans, isolation or restore behavior.
---

Identify the invariant, reader/writer versions and target database engine. Put integrity constraints in the database where possible. In a migration, establish the compatible schema first, backfill in bounded restartable batches, switch readers/writers and remove the old shape only once it is unused. Test on pre-change data and estimate lock time.

Use a real execution plan and representative cardinality before adding an index; measure read improvement and write cost. Keep transactions short, lock in a consistent order and handle the engine's retryable errors. An in-memory substitute does not prove locking, isolation or extension behavior.

For recovery, restore into an isolated database and verify contents and elapsed time against the target. For concurrency regressions, use independent connections and the production isolation level. Check the lesson index by symptom before repeating a migration or lock fix.

**Example: make an external ID mandatory.** Add a compatible nullable column first. Deploy writers that populate it, backfill by stable key and update only still-missing values. Pause and resume while a newer writer changes one row. Check missing values and duplicates within the intended tenant scope before enforcing constraints. Verify older binaries can still run at the chosen rollback point.

For contested writes or a slow query use `references/transactions.md`. Report the engine/version, data shape, invariant, observed result and remaining rollout risk.
