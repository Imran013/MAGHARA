---
name: database-engineering-practices
description: Engine-agnostic rules for MAĞARA database work - schema design, constraints and data integrity, zero-downtime migrations (expand/contract), indexing and query-plan-driven optimization, transactions, pagination, vector storage and re-embedding, and backup/restore with tested RPO/RTO. Use when designing or reviewing schemas, migrations, indexes, slow queries, vector storage, or backup/recovery plans.
---

# Database Engineering Practices

Engine-specific syntax depends on the database chosen by ADR (`maghara-project-context`). These rules apply regardless; translate them to the chosen engine's features and cite its documentation in the task.

## 1. Schema design

- Model from access patterns and invariants: list the queries and the rules that must never be violated before writing DDL.
- Enforce invariants in the database, not only in application code: `NOT NULL`, primary keys, foreign keys, unique constraints, check constraints. Application validation is for user feedback; DB constraints are for correctness.
- Keys: surrogate primary keys by default; time-ordered unique ids (e.g. UUIDv7/ULID) when ids are generated outside the DB or exposed publicly. Never expose sequential ids where enumeration is a risk.
- Timestamps stored in UTC with time-zone-aware types; `created_at`/`updated_at` on mutable entities.
- Money and exact quantities: fixed-precision decimal, never floating point.
- Text: UTF-8 everywhere; define collation explicitly when sorting/comparing Azerbaijani text matters (ə, ı/İ ordering and case rules).
- Enumerations: lookup table or check constraint; avoid free-text status columns.
- Soft delete only with a documented reason; it requires partial/filtered unique indexes and query discipline. Prefer archival tables for history.
- Every table has an owner area and a short comment describing it.

## 2. Migrations

- Migrations are versioned, forward-only files in the repo, applied by automation — never by hand in production. Never edit a migration that has run anywhere shared; add a new one.
- **Expand/contract** for every breaking change so old and new application versions can run simultaneously:
  1. Expand: add new nullable column/table/index; deploy code that writes both (or reads with fallback).
  2. Backfill in bounded batches (by key range, with sleep/throttle), idempotent and resumable.
  3. Switch reads; verify.
  4. Contract: enforce `NOT NULL`/constraints, then drop old structures in a later release.
- Know which operations take blocking locks or rewrite the table in the chosen engine (adding defaults, changing types, adding constraints, creating indexes). Use the engine's online/concurrent variants and lock timeouts; validate constraints separately when supported.
- Each migration states: expected lock behavior, estimated duration at production size, rollback/forward-fix plan, and whether it is safe to run during traffic.
- Test migrations against a production-sized, anonymized dataset before release.

## 3. Indexing and query optimization

- Optimize from evidence: capture the actual execution plan with runtime statistics for the slow query on realistic data, change one thing, re-measure. Record before/after plan summaries in the task.
- Composite index column order: equality predicates first, then range/sort columns; include columns needed to make the index covering for hot queries where the engine supports it.
- Every foreign key used in joins or cascades gets an index.
- Partial/filtered indexes for hot subsets (e.g. active rows). Expression indexes for normalized lookups (e.g. case-folded email).
- Each index has a named query it serves; remove unused indexes (they cost every write). Check engine usage statistics before dropping.
- Avoid N+1 query patterns; batch or join. Avoid `SELECT *` in application queries.
- Pagination: keyset/cursor (`WHERE (sort_key, id) > (:last_sort, :last_id) ORDER BY sort_key, id LIMIT n`) for large or infinite lists; offset pagination only for small bounded sets.
- Set statement timeouts for application roles; long analytical queries go to a replica or separate workload.

## 4. Transactions and concurrency

- Keep transactions short; never hold one across network calls (LLM, embedding, HTTP).
- Choose isolation level deliberately; document where higher isolation or explicit locking is needed (e.g. counters, inventory, uniqueness across rows).
- Writes triggered by retried requests must be idempotent (unique idempotency key or natural unique constraint + upsert).
- Use optimistic concurrency (version column) for user-editable records.

## 5. Vector storage (if vectors live in a database)

- Store vectors with: source `chunk_id`, `embedding_model`, `embedding_version`, dimension, and created timestamp. One index per model/version; never mix.
- Keep chunk text and metadata in normal relational/document structures; the vector index is a derived, rebuildable artifact.
- ANN index parameters (e.g. HNSW `m`, construction and search breadth; IVF list/probe counts) are tuned against recall@k vs. latency on the project eval set and recorded in an ADR. Measure recall against exact (brute-force) search on a sample.
- Filtered vector search: verify how the engine combines filters with ANN. Selective filters with post-filtering can return fewer than k results; use engine features for pre/iterative filtering or partition by tenant/language when needed.
- Re-embedding: add new vector column/index → backfill in batches → evaluate → switch reads → drop old after rollback window (expand/contract).
- Account for memory: index size ≈ vectors × dimension × bytes per component plus graph overhead; plan capacity before choosing dimension or quantization.

## 6. Backup and recovery

- Define RPO and RTO per data store in an ADR; derived stores (search/vector indexes, caches) may rely on rebuild instead of backup if rebuild time fits the RTO.
- Continuous/point-in-time recovery for the system-of-record database plus periodic full backups; backups encrypted, stored in a separate account/location, with retention policy.
- **A backup is valid only after a restore test.** Schedule automated restore drills to an isolated environment, verify row counts/checksums and application smoke tests, and record measured restore time against RTO.
- Before every destructive migration or bulk data fix: confirm a recent restorable backup exists and note its id in the task.

## 7. Data protection

- Least-privilege DB roles: separate migration/owner role from application role; application role has no DDL rights.
- No credentials in code, migrations, or logs; connection strings come from the secrets mechanism chosen by devops.
- Classify columns containing personal data; avoid copying them into logs, analytics, embeddings, or eval sets.
- Production data used outside production must be anonymized.

## 8. Review checklist

- [ ] Invariants enforced by constraints; types appropriate (UTC time, decimal money).
- [ ] Migration is expand/contract-safe, batched, lock behavior stated, rollback/forward-fix plan present.
- [ ] Every new index names the query it serves; plan evidence attached for performance changes.
- [ ] Pagination keyset for unbounded lists; statement timeouts set.
- [ ] Vector rows carry model/version; filtered ANN behavior verified.
- [ ] Restore of the affected store has been tested within the agreed interval.
