# ADR-003 — PostgreSQL 18, Drizzle ORM + drizzle-kit, PGlite for in-process tests

- Status: Proposed · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept; physical schema by database-administrator)

## Context
Relational, integrity-heavy domain (orders, stock, payments, promotions, RBAC, audit). Needs constraints, transactions with row locking, full-text and trigram search, JSON for typed content blocks, and a future option for vector search. Integration tests must run inside the Claude Code sandbox, where localhost binding is currently off and Docker is unavailable to agents. Tooling must not download binaries from non-npm hosts.

## Options
- DB: **PostgreSQL** (FTS, pg_trgm, JSONB, pgvector later, strong constraints) vs MySQL 8 (weaker FTS/extension story) vs SQLite (single writer, weak for concurrent checkout).
- ORM: **Drizzle** (pure TypeScript, SQL-first, no engine binary, drivers for `pg` and PGlite) vs Prisma 7 (migration schema engine binary downloaded from a non-npm host → blocked in the sandbox; heavier abstraction) vs Kysely (query builder only; migrations hand-rolled) vs raw `pg`.
- Test DB: **PGlite** (PostgreSQL compiled to WASM, npm-only, in-process, no port) vs embedded-postgres (needs TCP binding) vs Testcontainers (needs Docker).

## Decision
- **PostgreSQL 18** in production, staging, CI, and docker-compose dev (`postgres:18-bookworm`, digest-pinned).
- **Drizzle ORM 0.45.4** with `pg` 8.23.1 (pool) in the app; **drizzle-kit 0.31.11** generates SQL migrations committed under `src/db/migrations/`. Migrations are reviewed SQL, applied by `npm run db:migrate` as a separate deploy step (never implicitly at app boot in production). Drizzle 1.0 (currently RC) is adopted later via an ADR amendment.
- **PGlite 0.6.2** (`drizzle-orm/pglite`) for unit/integration tests and optional sandbox-only local dev (`DATABASE_URL=pglite://./.data/pglite`). PGlite embeds PostgreSQL 19; SQL must stay within PostgreSQL 18 features. **CI runs the full integration suite against real PostgreSQL 18; that run is authoritative.** Concurrency tests (row locks, `SKIP LOCKED`, parallel checkouts) run only on real PostgreSQL.
- Extensions: `pg_trgm` (search) required; `citext` allowed (DBA decides). Both verified loadable in PGlite 0.6.2 (MG-012 probe). No `pgvector` now.
- Conventions for the DBA: UUIDv7 primary keys (`uuidv7()` is native in PostgreSQL 18 and works in PGlite), `timestamptz` everywhere, money as integer qəpik with `CHECK (... >= 0)`, snake_case names, FK/unique/check constraints, explicit status columns (no blanket soft delete), human-facing numbers (order number) separate from PKs.

## Consequences
- + Tests run in-process in the sandbox with no Docker and no ports; CI proves behaviour on the real engine.
- + No ORM engine binaries; migrations are plain SQL reviewable by DBA and security.
- − Two engines in testing (PGlite/PG 19 vs PostgreSQL 18): differences are caught by the CI PostgreSQL job; PGlite is single-connection (no concurrency semantics).
- − Drizzle is pre-1.0; exact versions pinned, upgrades deliberate.
- Follow-up: DBA designs the physical schema from `domain-model.md`; Drizzle/PostgreSQL skills (see `skill-gaps.md`).

## Revisit when
Drizzle 1.0 stable ships; PGlite divergence causes repeated false results; a managed PostgreSQL is chosen (connection config only).
