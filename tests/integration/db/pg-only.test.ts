import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { runMigrations } from '@/db/migrate';
import { sqlRows, testDatabaseUrl } from './helpers';

/**
 * Needs real PostgreSQL 18 (CI service container): PGlite is single-connection and cannot prove
 * concurrency, and its ICU/collation set differs. Skipped unless TEST_DATABASE_URL is set
 * (database name must end with _test). Not runnable in the MG-019 sandbox: unverified locally.
 */
const url = testDatabaseUrl();

describe.skipIf(!url)('real PostgreSQL 18', () => {
  let h: DbHandle;
  beforeAll(async () => {
    h = await createDb(url!, { poolMax: 20 });
    await runMigrations(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it('runs PostgreSQL 18 with citext, pg_trgm and uuidv7()', async () => {
    const [v] = await sqlRows(h, 'SHOW server_version_num');
    expect(Number(v?.server_version_num)).toBeGreaterThanOrEqual(180000);
    const ext = await sqlRows(
      h,
      "SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm','citext')",
    );
    expect(ext).toHaveLength(2);
  });

  it('provides the az-x-icu collation (schema.md section 0 open item)', async () => {
    const rows = await sqlRows(h, "SELECT 1 FROM pg_collation WHERE collname = 'az-x-icu'");
    expect(rows).toHaveLength(1);
  });

  it('number_sequences allocation is gap-free and unique under 30 parallel callers', async () => {
    const scope = `test:${Date.now()}`;
    const alloc = `INSERT INTO number_sequences (scope, last_value) VALUES ('${scope}', 1) ON CONFLICT (scope) DO UPDATE SET last_value = number_sequences.last_value + 1 RETURNING last_value::int AS v`;
    const results = await Promise.all(Array.from({ length: 30 }, () => sqlRows(h, alloc)));
    const values = results.map((r) => Number(r[0]?.v)).sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it('migrator does not inherit the pool 15 s statement_timeout while waiting for the advisory lock', async () => {
    const holder = await h.runner();
    try {
      await holder.run('SELECT pg_advisory_lock(727274)');
      const started = Date.now();
      const waiter = runMigrations(h); // blocks on the lock held above
      await new Promise((r) => setTimeout(r, 16_000));
      await holder.run('SELECT pg_advisory_unlock(727274)');
      await expect(waiter).resolves.toBeDefined();
      expect(Date.now() - started).toBeGreaterThan(15_000);
    } finally {
      await holder.release();
    }
  }, 40_000);

  it('releases a pooled connection with the default statement_timeout restored', async () => {
    await runMigrations(h);
    const conn = await h.runner();
    try {
      const [row] = await conn.run('SHOW statement_timeout');
      expect(row?.statement_timeout).toBe('15s');
    } finally {
      await conn.release();
    }
  });
});
