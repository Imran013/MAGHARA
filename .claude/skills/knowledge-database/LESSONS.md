# Lessons: database

Scope: schema, migrations, queries, indexes, transactions, vector storage, backups and restores.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

### LES-009 — Pooled connection session settings leak into the migrator and abort the advisory-lock wait
- Date: 2026-12-09
- Task: MG-028
- Component: migration runner, pg pool
- Bug: Migrations failed while waiting for the advisory lock held by another runner.
- Root cause: The runner borrowed a pooled connection that carried the pool's session `statement_timeout` (15 s), which cancelled the lock wait.
- Incorrect approach: Assuming a pooled connection has default session settings.
- Verified solution: Set timeouts explicitly on the runner connection, reset them before releasing it to the pool, and make sure cleanup errors never mask the original error.
- Prevention: Never rely on inherited session settings for long-running or lock-waiting work. Set them explicitly and reset before release. In cleanup paths, preserve the original error.
- Regression test: tests/integration/db/pg-only.test.ts::migrator does not inherit the pool 15 s statement_timeout while waiting for the advisory lock
- Files: `src/db/` migrator, `tests/integration/db/pg-only.test.ts`
- Verified by: code-reviewer (real postgres:18, MG-028)

### LES-010 — Parallel test files on one shared real-PG database collide on concurrent GRANTs ("tuple concurrently updated")
- Date: 2026-12-09
- Task: MG-036
- Component: Vitest config, migrator, grants.sql, real-Postgres integration tests
- Bug: Intermittent "tuple concurrently updated" failures in `test:pg` (forced repro 231/600 runs).
- Root cause: Parallel Vitest files on the same database each ran GRANTs on the same catalog objects (the migrator re-grants the drizzle schema/table on every run, plus `grants.sql`); concurrent catalog updates to one object are not allowed in Postgres.
- Incorrect approach: Treating the failures as test flakiness and retrying.
- Verified solution: Split Vitest into projects `unit` and `pg-shared-db`; `pg-shared-db` sets `fileParallelism: false` and lists the shared-DB files in `PG_SHARED_DB_FILES`.
- Prevention:
  - Serialise every test file that migrates or grants on the shared database; add any new such file to `PG_SHARED_DB_FILES` (a manual list, no guard for unlisted files).
  - Never run `db:migrate` and `db:grants` concurrently against one database.
- Regression test: tests/integration/db/pg-only.test.ts and tests/integration/db/grants.pg.test.ts (run via `test:pg`, 6/6 consecutive green runs)
- Files: `vitest.config.*`, `tests/integration/db/pg-only.test.ts`, `tests/integration/db/grants.pg.test.ts`
- Verified by: code-reviewer (MG-036)
