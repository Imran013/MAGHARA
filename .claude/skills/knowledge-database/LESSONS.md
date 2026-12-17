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

### LES-014 — Deferred last-row guard trigger must refuse REPEATABLE READ
- Date: 2026-12-09
- Task: MG-049
- Component: identity migration 0003, last-Owner deferred constraint trigger
- Bug: Two concurrent Owner removals both committed under REPEATABLE READ, leaving 0 Owners.
- Root cause: The trigger locked the Owner role row (FOR NO KEY UPDATE) then checked NOT EXISTS. Under REPEATABLE READ the transaction snapshot is fixed, and a lock alone raises no serialization error, so the check never saw the other commit.
- Incorrect approach: Assuming a row lock makes the existence check safe at every isolation level.
- Verified solution: The guard raises 25000 when `current_setting('transaction_isolation') = 'repeatable read'`. READ COMMITTED is covered by the lock plus the fresh statement snapshot (23514). SERIALIZABLE is covered by SSI (40001).
- Prevention:
  - A guard that depends on other transactions' commits must handle all three isolation levels explicitly.
  - Race tests must cover READ COMMITTED, REPEATABLE READ and SERIALIZABLE on real PG.
  - BEFORE INSERT triggers fire before ON CONFLICT, so the seed must run as the migration owner when an INSERT guard is owner-only.
- Regression test: tests/integration/db/pg-only.test.ts (REPEATABLE READ and SERIALIZABLE last-Owner race cases)
- Files: `src/db/migrations/0003_identity_create_tables_triggers_seed.sql`, `tests/integration/db/pg-only.test.ts`
- Verified by: security-engineer (real PG, MG-049)

### LES-023 — A contract enum value backed by an FK reference table must be seeded in the same migration
- Date: 2026-12-10
- Task: MG-075
- Component: locales reference table, registration
- Bug: Registering with locale `en` failed on the foreign key to `locales`, although `en` was a valid value in the API contract.
- Root cause: The contract (LOCALES) allowed `en`, but the platform seed only inserted `az`.
- Incorrect approach: Tests asserted "only az is seeded", which hid the gap and had to change with the fix.
- Verified solution: Migration 0006 seeds `en`; seed code and the "only X seeded" tests were updated together.
- Prevention: When a contract enum is backed by an FK reference table, seed every value by migration in the same change, and add a test that every contract value exists in the table. Update tests that pin the old seeded set in the same change.
- Regression test: tests/integration/db/seed.test.ts; tests/integration/customer/register-verify.test.ts
- Files: `src/db/migrations/0006_platform_seed_locale_en.sql`, `src/db/seed/platform.ts`
- Verified by: qa-engineer (MG-075)

### LES-024 — Run prettier on drizzle-kit generated migration meta
- Date: 2026-12-10
- Task: MG-076 (seen in MG-071 security review; MG-075 applied it)
- Component: `src/db/migrations/meta/`
- Bug: CI static format check failed after `drizzle-kit generate`.
- Root cause: drizzle-kit writes `_journal.json` and snapshot JSON in a format prettier rejects.
- Incorrect approach: Committing generated meta as is.
- Verified solution: Run `npx prettier --write src/db/migrations/meta` after every generate.
- Prevention: Make the prettier step part of every migration-generating change, before commit.
- Regression test: CI static format check (prettier --check)
- Files: `src/db/migrations/meta/`
- Verified by: team-lead (CI evidence)

### LES-038 — The runtime DB role must not DELETE or TRUNCATE financial evidence tables
- Date: 2026-12-16
- Task: MG-177
- Component: `scripts/db/grants.sql` and the migration that applies it
- Stage: migration
- Bug: The runtime application role could DELETE financial refund rows.
- Root cause: A blanket grant on all tables included DELETE, and no later revoke was applied to money-evidence tables.
- Incorrect approach: Granting DELETE on all tables to the runtime role, then relying on application code to avoid it.
- Verified solution: `REVOKE DELETE, TRUNCATE ON refunds FROM mg_app` in `scripts/db/grants.sql`, mirrored in the migration; `payment_events` keeps no DELETE.
- Prevention: After any blanket grant, revoke DELETE and TRUNCATE on append-only money tables, and assert it in a grants test.
- Regression test: `tests/integration/db/grants.pg.test.ts`; `test:pg` passed
- Files: `scripts/db/grants.sql`, `tests/integration/db/grants.pg.test.ts`
- Verified by: security-engineer (MG-177 verified_fix, LOW 4)

### LES-039 — A runtime role must not INSERT privileged role rows; guard them in the database
- Date: 2026-12-16
- Task: MG-049
- Component: `src/db/migrations/0003_identity_create_tables_triggers_seed.sql` (staff_roles)
- Stage: migration
- Bug: The runtime role could INSERT a staff role flagged `is_system`, creating a privileged role through the app connection.
- Root cause: Table grants allowed INSERT, and no trigger checked who was creating a system or owner role.
- Incorrect approach: Relying on application checks alone to keep `is_system` and owner roles out of ordinary writes.
- Verified solution: An INSERT trigger on staff_roles allows `is_system`/`is_owner` rows only for the owner, otherwise raises SQLSTATE 55000; no SET ROLE path exists for the runtime role.
- Prevention: Guard privileged reference rows with a database trigger, not only in application code, and test the rejection SQLSTATE.
- Regression test: `tests/integration/db/identity.test.ts` (staff_roles guard, SQLSTATE 55000); `test:pg` passed
- Files: `src/db/migrations/0003_identity_create_tables_triggers_seed.sql`, `tests/integration/db/identity.test.ts`
- Verified by: security-engineer (MG-049 verified, F2)

### LES-048 — A CHECK made of OR-ed predicates passes when a column is NULL; wrap each predicate in coalesce
- Date: 2026-12-17
- Task: MG-206
- Component: promotions schema CHECK constraint (`src/db/**`)
- Stage: migration
- Bug: A CHECK built from OR-ed predicates on a nullable column accepted rows that the rule should have rejected.
- Root cause: A SQL CHECK passes unless its expression is false. A predicate on NULL yields NULL, so an OR of such predicates is NULL and the check passes.
- Incorrect approach: Writing the constraint as a plain OR of comparisons on a nullable column.
- Verified solution: Wrap each predicate in `coalesce(..., false)` so that NULL evaluates to false.
- Prevention: Every CHECK over a nullable column must evaluate to a definite true or false. Wrap predicates in `coalesce(..., false)` and add a test that inserts a NULL row and expects rejection.
- Regression test: `tests/integration/db/promotions.test.ts`
- Files: `tests/integration/db/promotions.test.ts`, promotions migration under `src/db/migrations/**`
- Verified by: team-lead (MG-217 dispatch; author-caught, not an independent check)

### LES-053 — A new trigger function in public is executable by PUBLIC by default; revoke EXECUTE and assert it on real PostgreSQL
- Date: 2026-12-17
- Task: MG-218
- Component: content trigger functions in `src/db/migrations/0026_content_triggers_seed_custom.sql` and the real-PG grants test
- Stage: migration
- Bug: A trigger function created in the `public` schema was executable by roles other than the owner, including the runtime role.
- Root cause: PostgreSQL grants EXECUTE on a newly created function to PUBLIC by default. PGlite does not enforce this, so the in-process suite passed without it.
- Incorrect approach: Relying on the PGlite test run as proof of the grant state.
- Verified solution: `REVOKE EXECUTE ON FUNCTION nav_items_tree_guard() FROM PUBLIC` in the same migration, with a real-PG assertion that PUBLIC has no EXECUTE.
- Prevention: After creating any function in `public`, revoke EXECUTE from PUBLIC in the same migration and assert `has_function_privilege('public', ..., 'EXECUTE')` is false in a real-PG test. PGlite cannot catch this.
- Regression test: `tests/integration/db/content.pg.test.ts::nav_items_tree_guard is not executable by PUBLIC` (run via `test:pg`)
- Files: `src/db/migrations/0026_content_triggers_seed_custom.sql`, `tests/integration/db/content.pg.test.ts`
- Verified by: qa-engineer (MG-218 verified_by); a real-PG run caught the gap, author-reported
