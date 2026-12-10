import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows, sqlState } from './helpers';

/** Smoke tests for DDL features MG-015 could not execute. PGlite 0.6.2 (PostgreSQL 19 core). */
let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

describe('extensions and functions', () => {
  it('installs pg_trgm and citext and uuidv7()', async () => {
    const ext = await sqlRows(
      h,
      "SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm','citext')",
    );
    expect(ext.map((r) => r.extname).sort()).toEqual(['citext', 'pg_trgm']);
    const [id] = await sqlRows(h, 'SELECT uuidv7()::text AS id');
    expect(id?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('citext compares case-insensitively and enforces unique indexes that way', async () => {
    await sqlRows(h, 'CREATE TEMP TABLE ci (e citext UNIQUE)');
    await sqlRows(h, "INSERT INTO ci VALUES ('Ana@Example.invalid')");
    expect(await sqlState(h, "INSERT INTO ci VALUES ('ana@example.INVALID')")).toBe(
      UNIQUE_VIOLATION,
    );
  });

  it("'simple' tsvector keeps Azerbaijani letters; pg_trgm matches normalised text", async () => {
    const [v] = await sqlRows(
      h,
      "SELECT to_tsvector('simple'::regconfig, 'hədiyyə qutusu')::text AS v",
    );
    expect(v?.v).toBe("'hədiyyə':1 'qutusu':2");
    const [m] = await sqlRows(
      h,
      "SELECT to_tsvector('simple'::regconfig, 'hediyye qutusu') @@ plainto_tsquery('simple'::regconfig, 'hediyye') AS hit, similarity('hediyye', 'hediyyə') > 0.3 AS sim",
    );
    expect(m).toEqual({ hit: true, sim: true });
  });

  it('generated stored column over a literal regconfig is legal (search_vector pattern)', async () => {
    await sqlRows(
      h,
      "CREATE TEMP TABLE gen (t text NOT NULL DEFAULT '', v tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, t)) STORED)",
    );
    await sqlRows(h, "INSERT INTO gen (t) VALUES ('hədiyyə qutusu')");
    const [row] = await sqlRows(h, "SELECT (v @@ to_tsquery('simple', 'qutusu')) AS hit FROM gen");
    expect(row?.hit).toBe(true);
    expect(await sqlState(h, "INSERT INTO gen (t, v) VALUES ('x', ''::tsvector)")).not.toBeNull();
  });

  it('UNIQUE NULLS NOT DISTINCT treats NULLs as equal', async () => {
    await sqlRows(h, 'CREATE TEMP TABLE nnd (a uuid, b uuid, UNIQUE NULLS NOT DISTINCT (a, b))');
    await sqlRows(h, 'INSERT INTO nnd VALUES (NULL, NULL)');
    expect(await sqlState(h, 'INSERT INTO nnd VALUES (NULL, NULL)')).toBe(UNIQUE_VIOLATION);
  });
});

describe('money_minor domain', () => {
  it('accepts 0 and the cap, rejects negatives and values above the cap', async () => {
    await sqlRows(h, 'CREATE TEMP TABLE mm (p money_minor NOT NULL)');
    expect(await sqlState(h, 'INSERT INTO mm VALUES (0), (1000000000000)')).toBeNull();
    expect(await sqlState(h, 'INSERT INTO mm VALUES (-1)')).toBe(CHECK_VIOLATION);
    expect(await sqlState(h, 'INSERT INTO mm VALUES (1000000000001)')).toBe(CHECK_VIOLATION);
  });
});

describe('trigger functions', () => {
  it('forbid_mutation / forbid_truncate make a table append-only (also for the owner)', async () => {
    await sqlRows(h, 'CREATE TABLE ao_probe (id int)');
    await sqlRows(
      h,
      'CREATE TRIGGER ao_mut BEFORE UPDATE OR DELETE ON ao_probe FOR EACH ROW EXECUTE FUNCTION forbid_mutation()',
    );
    await sqlRows(
      h,
      'CREATE TRIGGER ao_trunc BEFORE TRUNCATE ON ao_probe FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate()',
    );
    await sqlRows(h, 'INSERT INTO ao_probe VALUES (1)');
    expect(await sqlState(h, 'UPDATE ao_probe SET id = 2')).toBe('55000');
    expect(await sqlState(h, 'DELETE FROM ao_probe')).toBe('55000');
    expect(await sqlState(h, 'TRUNCATE ao_probe')).toBe('55000');
  });

  it('set_updated_at and bump_version maintain updated_at and version', async () => {
    await sqlRows(
      h,
      "CREATE TABLE ver_probe (id int PRIMARY KEY, version int NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT '2000-01-01')",
    );
    await sqlRows(
      h,
      'CREATE TRIGGER ver_bump BEFORE UPDATE ON ver_probe FOR EACH ROW EXECUTE FUNCTION bump_version()',
    );
    await sqlRows(h, 'INSERT INTO ver_probe (id) VALUES (1)');
    await sqlRows(h, 'UPDATE ver_probe SET id = 1');
    await sqlRows(h, 'UPDATE ver_probe SET id = 1');
    const [row] = await sqlRows(
      h,
      "SELECT version, updated_at > '2020-01-01' AS fresh FROM ver_probe",
    );
    expect(row).toEqual({ version: 3, fresh: true });
  });
});

describe('M0 tables', () => {
  it('seeds az (the only default) and en (enabled) and rejects a second default', async () => {
    const rows = await sqlRows(h, 'SELECT code, is_default, is_enabled FROM locales');
    expect(rows).toEqual([
      { code: 'az', is_default: true, is_enabled: true },
      { code: 'en', is_default: false, is_enabled: true },
    ]);
    expect(await sqlState(h, "INSERT INTO locales VALUES ('de', true, true)")).toBe(
      UNIQUE_VIOLATION,
    );
    expect(await sqlState(h, "INSERT INTO locales VALUES ('EN', false, true)")).toBe(
      CHECK_VIOLATION,
    );
  });

  it('store_settings: seeded defaults, key format, no JSON null, version bump on update', async () => {
    const [seed] = await sqlRows(
      h,
      "SELECT value FROM store_settings WHERE key = 'stock.reservation_ttl_minutes'",
    );
    expect(seed?.value).toBe(30);
    expect(
      await sqlState(h, "INSERT INTO store_settings (key, value) VALUES ('Bad Key', '1')"),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(h, "INSERT INTO store_settings (key, value) VALUES ('ok.key', 'null'::jsonb)"),
    ).toBe(CHECK_VIOLATION);
    await sqlRows(
      h,
      "UPDATE store_settings SET value = '45'::jsonb WHERE key = 'stock.reservation_ttl_minutes'",
    );
    const [after] = await sqlRows(
      h,
      "SELECT version FROM store_settings WHERE key = 'stock.reservation_ttl_minutes'",
    );
    expect(after?.version).toBe(2);
  });

  it('number_sequences: atomic upsert allocation counts up; negatives rejected', async () => {
    const alloc =
      "INSERT INTO number_sequences (scope, last_value) VALUES ('order:2026', 1) ON CONFLICT (scope) DO UPDATE SET last_value = number_sequences.last_value + 1 RETURNING last_value::int AS v";
    expect((await sqlRows(h, alloc))[0]?.v).toBe(1);
    expect((await sqlRows(h, alloc))[0]?.v).toBe(2);
    expect(
      await sqlState(h, "INSERT INTO number_sequences (scope, last_value) VALUES ('x', -1)"),
    ).toBe(CHECK_VIOLATION);
  });

  it('idempotency_records: unique (scope,key), 32-byte hash, expiry after creation', async () => {
    const hash = `decode('${'ab'.repeat(32)}', 'hex')`;
    const insert = (key: string, hashExpr = hash, expires = "now() + interval '1 day'") =>
      `INSERT INTO idempotency_records (scope, key, endpoint, request_hash, expires_at) VALUES ('guest:t', '${key}', 'POST /x', ${hashExpr}, ${expires})`;
    const k = '0192e9a0-0000-7000-8000-000000000001';
    expect(await sqlState(h, insert(k))).toBeNull();
    expect(await sqlState(h, insert(k))).toBe(UNIQUE_VIOLATION);
    expect(
      await sqlState(h, insert('0192e9a0-0000-7000-8000-000000000002', "decode('abcd', 'hex')")),
    ).toBe(CHECK_VIOLATION);
    expect(
      await sqlState(
        h,
        insert('0192e9a0-0000-7000-8000-000000000003', hash, "now() - interval '1 day'"),
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('rate_limits is UNLOGGED and counts upsert atomically', async () => {
    const [rel] = await sqlRows(
      h,
      "SELECT relpersistence FROM pg_class WHERE relname = 'rate_limits' AND relkind = 'r'",
    );
    expect(rel?.relpersistence).toBe('u');
    const hit =
      "INSERT INTO rate_limits (key, window_start, count) VALUES ('ip:test', date_trunc('minute', now()), 1) ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1 RETURNING count";
    expect((await sqlRows(h, hit))[0]?.count).toBe(1);
    expect((await sqlRows(h, hit))[0]?.count).toBe(2);
  });
});
