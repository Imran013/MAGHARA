---
name: vitest-pglite-testing
description: Vitest 5 plus PGlite testing recipes for MAĞARA - config, per-file template-cloned in-process database, calling route handlers directly, TEST_DATABASE_URL switch to real PostgreSQL 18, fast-check usage, and coverage thresholds. Use when writing or reviewing unit, module, and API integration tests.
---

# Vitest + PGlite testing

Version scope: Vitest 5.1.2, PGlite 0.6.2, fast-check (ADR-003, ADR-011). Docs: https://vitest.dev/config/, https://pglite.dev/docs. Discipline (red-green, no mock-only tests) is in `test-driven-development`; property tests in `property-based-testing`. Browser journeys: `playwright-e2e-ts`.

## Layers
- Unit (pure functions: money, normalisation, state machine): no DB, milliseconds.
- Module/integration (`src/server/<module>/*.test.ts`): module public API against a real schema via PGlite.
- API (route handler in-process): import the handler and call `GET(new Request(url, init))`; assert status, headers, RFC 9457 body, DB effects. No HTTP server needed.
- Anything depending on concurrency, locks, isolation, FTS ranking, `EXPLAIN` plans, extension availability: run against real PostgreSQL 18 (CI service container) — PGlite is single-connection and a different server major.

## Config (`vitest.config.ts`)
- `test.environment: 'node'` for server tests; `jsdom`/`happy-dom` only for client component tests via per-file `// @vitest-environment` or separate projects (`test.projects`).
- `globalSetup` builds the PGlite template once; `setupFiles` for per-file helpers. `pool: 'forks'` (or default) with isolation on; PGlite instances are not shared across workers.
- Alias `@/` to match tsconfig; `server-only` aliased to an empty module for tests.
- `coverage`: provider `v8`, include `src/server/**`, `src/lib/**`, exclude generated code, route boilerplate; thresholds (starting point): lines/statements 80, branches 75 globally, 90+ for `money`, `auth`, state machines. Thresholds are a floor, not a goal: review for meaningful assertions.

## DB per test file
- Template approach: in `globalSetup`, create a PGlite, apply all committed migrations, dump the data dir (`dumpDataDir()`); per file create `new PGlite({ loadDataDir: template })` (clone is fast) and wrap with `drizzle-orm/pglite`. Per test: either truncate touched tables in `beforeEach`, or run each test in a transaction that is rolled back (only if code under test uses the injected `tx`/db handle and does not open its own transaction; otherwise use truncate).
- Load needed extensions explicitly (`pg_trgm` from `@electric-sql/pglite/contrib/pg_trgm`) and confirm they exist; tests that need unavailable features are tagged and skipped on PGlite, run on real PG.
- Use the real migrations, never `push`/hand-written schema, so migration bugs surface.

## Switching to real PostgreSQL
- `TEST_DATABASE_URL` set -> `createDb` uses `pg` Pool against it (CI service `postgres:18`), each file gets its own schema or database cloned `CREATE DATABASE ... TEMPLATE`. Unset -> PGlite. The same test code runs both ways; CI runs both (PGlite for speed signal, PG 18 authoritative).
- Never point `TEST_DATABASE_URL` at a non-test database; the helper refuses names not ending in `_test` and refuses production hosts.

## Writing good tests
- Arrange data via factories (`makeProduct({ ... })`) that return valid defaults; seed time with `vi.useFakeTimers()`/an injected clock, not real `Date.now()`; seed randomness (ids, tokens) via injected generators.
- Assert behaviour and persisted state, not call counts. Mock only boundaries (payment provider, mailer, clock); the file adapters (`Mailer`, `MediaStorage`) are the preferred fakes.
- Each bug fix gets a regression test that fails before the fix.
- fast-check: `fc.assert(fc.property(...), { numRuns: 200 })` for money arithmetic, text normalisation idempotence, cursor encode/decode roundtrip, state machine transitions; keep failing seeds (`seed`, `path`) in the test as an example case.

## Pitfalls
- Leaking state across files via module-level singletons (`db`, pools); inject the db or reset modules (`vi.resetModules()`).
- `vi.mock` hoisting surprises: use `vi.hoisted` for factories referencing variables.
- Asserting on Azerbaijani collation/ordering with PGlite; collation support differs from the real server image, test on PG 18.
- Slow suites: measure (`--reporter=verbose`, `--logHeapUsage`); template cloning removes migration cost, so if tests are slow look at truncation or unneeded seeding.
