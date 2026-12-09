---
name: drizzle-postgres
description: Drizzle ORM 0.45 with PostgreSQL 18 and PGlite for MAĞARA - schema definition, typed queries, transactions, safe sql templates, drizzle-kit reviewed-SQL migrations, pg vs PGlite driver factory, pg_trgm/FTS and UUIDv7 usage, and PGlite limits. Use when writing schema, queries, migrations, or DB test setup.
---

# Drizzle + PostgreSQL (MAĞARA)

Version scope: drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, PostgreSQL 18, PGlite 0.6.2 (ADR-003). Docs: https://orm.drizzle.team/docs, https://pglite.dev/docs. Engine-agnostic rules live in `database-engineering-practices`; this file covers the tool specifics. Drizzle 1.0 is a framework-major change (needs an ADR amendment); do not use 1.0-beta APIs.

## Layout
- Schema: `src/server/db/schema/*.ts` (one file per module, re-exported). Queries live inside the owning module, never in route handlers.
- Migrations: `drizzle/` generated SQL, committed, reviewed like code. Config `drizzle.config.ts` (dialect `postgresql`, `casing: 'snake_case'`).

## Schema rules
- Names: snake_case in DB, camelCase in TS via `casing`. Money as `integer`/`bigint` qəpik, never `numeric` floats; timestamps `timestamp({ withTimezone: true, mode: 'date' })`.
- IDs: UUIDv7. PostgreSQL 18 has `uuidv7()`; use `.default(sql\`uuidv7()\`)`. Verify `uuidv7()` exists in PGlite 0.6 (PG 19 core, expected yes) before relying on it in tests; otherwise generate in app.
- Declare constraints in schema: `notNull`, `unique`, `check(...)`, FKs with explicit `onDelete`. Index in the table's third argument callback; partial/expression indexes via `.where(sql...)`/`sql`.
- Enums: prefer text + `check` constraint over `pgEnum` when values may change (enum alteration is awkward in migrations).
- Search: FTS config `simple` over app-normalised text in a generated/maintained `tsvector` column with GIN; `pg_trgm` GIN (`gin_trgm_ops`) on normalised title columns. Extensions created in a migration (`CREATE EXTENSION IF NOT EXISTS pg_trgm`), hand-edited into the generated SQL.

## Queries
- Use the query builder (`db.select().from(t).where(and(eq(...), ...))`). Dynamic filters: build `SQL[]` conditions and `and(...conds)`; `and()` ignores `undefined`.
- Raw SQL only through the `sql` tagged template: interpolated values become bind parameters. NEVER build SQL by string concatenation or `sql.raw(userInput)`. Identifiers via `sql.identifier(...)` from an allow-list only.
- Select only needed columns for list endpoints; cursor pagination with a stable `(sort_key, id)` tuple comparison, not OFFSET.
- `returning()` for inserts/updates; check affected rows for optimistic concurrency (`where version = $v`), 0 rows -> conflict error.
- `onConflictDoNothing/DoUpdate` for idempotency keys; the unique constraint is the guard, not a pre-read.

## Transactions
- `await db.transaction(async (tx) => { ... })`: pass `tx` explicitly down the call chain (type `Db | Tx`, define one alias). Everything in the unit of work, including the audit-log row and pg-boss `send` with the same connection if supported, uses the same `tx`.
- No network calls (payment, email) inside a transaction. Row locks: `.for('update')` on the minimal rows; order lock acquisition consistently to avoid deadlocks. Stock/inventory decrements as one conditional `UPDATE ... WHERE stock >= $n`.
- Isolation default (read committed) is assumed; use `FOR UPDATE` or constraints rather than raising isolation, unless an ADR says otherwise.

## Migrations (drizzle-kit)
- Flow: edit schema -> `drizzle-kit generate` -> read the SQL -> hand-fix (extensions, concurrent index, backfills) -> commit -> `drizzle-kit migrate` (or the app's migrate script) in deploy step. Never `drizzle-kit push` outside a throwaway local DB.
- Follow expand/contract (see `database-engineering-practices`): additive migration first, deploy code, then destructive. `CREATE INDEX CONCURRENTLY` cannot run inside a transaction block; put it in its own migration file/step and verify how the runner handles it.
- Never edit an applied migration; add a new one. CI checks `generate` yields no diff (schema/migration drift).

## Driver factory (pg vs PGlite)
- One `createDb(config)` returning the same Drizzle type: `drizzle-orm/node-postgres` with a `pg` `Pool` in app/CI; `drizzle-orm/pglite` with `new PGlite()` for fast tests. Select by `TEST_DATABASE_URL`/env, never by `NODE_ENV` sniffing in modules.
- Pool: one module-level singleton (guard against Next dev HMR duplicating it via `globalThis`), explicit `max`, `pool.end()` on SIGTERM. Set `statement_timeout` and `idle_in_transaction_session_timeout` on connections.
- PGlite limits: single connection (no real concurrency, so it cannot prove lock/deadlock/isolation behaviour), some extensions unavailable or need explicit loading (`pg_trgm` via `@electric-sql/pglite/contrib/pg_trgm` — confirm it loads), server major differs from prod PG 18. Concurrency, locking, FTS ranking and plan checks must also run against real PostgreSQL 18 in CI.

## Pitfalls
- `timestamp` default `mode: 'date'` returns JS Date; serialise explicitly at the API edge.
- `bigint` columns: mode `'number'` is unsafe above 2^53; use `'bigint'` or keep qəpik in `integer` when bounded.
- Relational query API (`db.query.*`) is fine for reads with `with:`; avoid N+1 by joining or `with`, and check emitted SQL for hot paths.
- Do not catch and swallow unique-violation (`23505`) generically; map specific constraint names to domain errors.
