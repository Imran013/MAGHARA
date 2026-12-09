# ADR-008 — pg-boss jobs inside the app process

- Status: Accepted (see DECISIONS.md) · Amended by ADR-020 (MG-025, proposed), ADR-021 (MG-027, accepted: purge and alert jobs) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Needed asynchronous work: transactional emails, stock-reservation expiry, payment reconciliation, sandbox webhook delivery, catalog change events, periodic cleanup. Volumes are tiny. No Redis or broker is wanted (ADR-001).

## Options
1. **pg-boss 12 (PostgreSQL-backed queue, `SKIP LOCKED`, cron, retries) running inside the Next.js process.** No new infrastructure; one deployable.
2. pg-boss in a separate worker container. Isolation of CPU; second process to build/deploy/monitor.
3. Graphile Worker. Comparable; pg-boss has built-in cron and simpler API.
4. BullMQ + Redis. New stateful service.
5. OS cron calling HTTP endpoints. Fragile, needs auth for internal endpoints, no retries.

## Decision
- **pg-boss 12.41.0**, schema `pgboss` in the main database, started from `src/instrumentation.ts` `register()` when `process.env.NEXT_RUNTIME === 'nodejs'` and `JOBS_ENABLED=true`; graceful `stop()` on `SIGTERM`.
- Queues and schedules as in `overview.md` §10; handler concurrency ≤ 2 per queue by default.
- Jobs that must not be lost are enqueued inside the business transaction (pg-boss `db` option adapted to the Drizzle transaction). M0 includes a spike test proving atomicity; if it fails, use an `outbox` table written in the transaction and drained by a 5-second job.
- Handlers are idempotent (keyed by business ids), retry with exponential backoff (limit 5–10), failures logged at `error`.
- Tests call handler functions directly with a PGlite `Ctx`; the pg-boss runtime itself is exercised in the CI PostgreSQL job (pg-boss uses `pg`, not PGlite).
- Splitting later: run the same image with `JOBS_ENABLED=true` on a dedicated container and `false` on web replicas — no code change.

## Consequences
- + No extra services; jobs share transactions and backups with business data.
- − Jobs share CPU with web requests; bounded concurrency; image processing is synchronous in the upload request instead (ADR-009).
- − With multiple web replicas, cron jobs are still singleton (pg-boss schedules are deduplicated in the DB).

## Revisit when
Job throughput or latency affects web p95, or the AI phase adds heavy embedding workloads (then dedicated worker container).
