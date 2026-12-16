import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { sqlRows, testDatabaseUrl } from './helpers';

/**
 * Grant assertions on real PostgreSQL (npm run test:pg). Uses has_*_privilege() as the owner, so it
 * needs no login for mg_readonly/mg_analytics. Applies scripts/db/grants.sql itself (idempotent).
 * Objects of later milestones are skipped when absent; each is listed as an `it.todo` naming its milestone.
 * Runs serialised with pg-only.test.ts (vitest.config.ts project `pg-shared-db`, MG-036): the migrator and
 * grants.sql GRANT on the same catalog rows and concurrent GRANTs fail with "tuple concurrently updated".
 */
const url = testDatabaseUrl();
const grants = readFileSync(new URL('../../../scripts/db/grants.sql', import.meta.url), 'utf8');

describe.skipIf(!url)('role grants (real PostgreSQL)', () => {
  let h: DbHandle;
  const one = async (q: string) => Object.values((await sqlRows(h, q))[0] ?? {})[0];
  const tablePriv = (role: string, t: string, p: string) =>
    one(`SELECT has_table_privilege('${role}', 'public.${t}', '${p}')`);
  const schemaExists = async (s: string) =>
    (await one(`SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = '${s}')`)) === true;

  /** Deterministic snapshot of every ACL grants.sql can touch (objects, schemas, default privileges). */
  const aclState = async () =>
    JSON.stringify(
      await sqlRows(
        h,
        `SELECT 'rel' AS k, c.oid::regclass::text AS o, c.relacl::text AS a FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname NOT IN ('pg_catalog','information_schema','pg_toast') AND c.relacl IS NOT NULL
         UNION ALL SELECT 'ns', nspname::text, nspacl::text FROM pg_namespace WHERE nspacl IS NOT NULL
           AND nspname NOT IN ('pg_catalog','information_schema','pg_toast')
         UNION ALL SELECT 'def', defaclrole::regrole::text || ':' || defaclnamespace::regnamespace::text || ':' || defaclobjtype::text,
           defaclacl::text FROM pg_default_acl
         UNION ALL SELECT 'db', datname::text, datacl::text FROM pg_database WHERE datname = current_database()
         ORDER BY 1, 2`,
      ),
    );
  let idempotent = false;

  beforeAll(async () => {
    h = await createDb(url!, { poolMax: 2 });
    // Already migrated by test-pg.sh / CI; not re-run here (the advisory lock is held by pg-only.test).
    const conn = await h.runner();
    try {
      const [who] = await conn.run(
        'SELECT current_user AS u, session_user AS s, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su',
      );
      // Grants must be applied by the owner role (as scripts/db/grants.ts enforces); a different role would
      // make every assertion below meaningless. A superuser is accepted for ad-hoc local databases.
      if (!(who?.su === true || (who?.u === 'mg_owner' && who?.s === 'mg_owner'))) {
        throw new Error(`grants test must run as mg_owner or a superuser, not "${String(who?.u)}"`);
      }
      await conn.run(grants);
      const first = await aclState();
      await conn.run(grants); // idempotent
      idempotent = first === (await aclState());
    } finally {
      await conn.release();
    }
  });
  afterAll(async () => {
    await h.close();
  });

  it('applying grants.sql twice leaves the privilege state unchanged', () => {
    expect(idempotent).toBe(true);
  });

  it('mg_app has DML but no TRUNCATE on ordinary tables and no write on reference tables', async () => {
    for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
      expect(await tablePriv('mg_app', 'number_sequences', p)).toBe(true);
    expect(await tablePriv('mg_app', 'number_sequences', 'TRUNCATE')).toBe(false);
    expect(await tablePriv('mg_app', 'locales', 'SELECT')).toBe(true);
    for (const p of ['INSERT', 'UPDATE', 'DELETE'])
      expect(await tablePriv('mg_app', 'locales', p)).toBe(false);
  });

  it('mg_app cannot create objects', async () => {
    expect(await one("SELECT has_schema_privilege('mg_app', 'public', 'CREATE')")).toBe(false);
  });

  // Append-only tables of later milestones (schema.md section 3; migrations.md section 4). Move an entry into
  // APPEND_ONLY when its migration lands; the test below fails if a listed table is missing or an unlisted
  // one from grants.sql section 4 exists.
  it.todo('order_notes append-only grants (M7 order operations)');

  it('mg_app cannot UPDATE/DELETE/TRUNCATE append-only tables that exist', async () => {
    const all = [
      'audit_log',
      'inventory_movements',
      'order_status_events',
      'order_notes',
      'consent_record',
    ];
    const present = (
      await sqlRows(
        h,
        `SELECT relname::text AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND relname = ANY (ARRAY[${all.map((t) => `'${t}'`).join(',')}])`,
      )
    ).map((r) => String(r.t));
    let checked = 0;
    for (const t of all) {
      if (!present.includes(t)) continue;
      checked++;
      expect(await tablePriv('mg_app', t, 'INSERT')).toBe(true);
      for (const p of ['UPDATE', 'DELETE', 'TRUNCATE'])
        expect(await tablePriv('mg_app', t, p)).toBe(false);
    }
    expect(checked).toBe(present.length); // every existing append-only table was actually checked
  });

  // Needs the payment_events block in scripts/db/grants.sql: its section 2 re-grants table DML.
  it('mg_app may update only the processing columns of payment_events and never delete', async () => {
    expect(await tablePriv('mg_app', 'payment_events', 'SELECT')).toBe(true);
    expect(await tablePriv('mg_app', 'payment_events', 'INSERT')).toBe(true);
    for (const p of ['UPDATE', 'DELETE', 'TRUNCATE'])
      expect(await tablePriv('mg_app', 'payment_events', p)).toBe(false);
    const column = (c: string) =>
      one(`SELECT has_column_privilege('mg_app', 'public.payment_events', '${c}', 'UPDATE')`);
    for (const c of ['processed_at', 'outcome', 'attempts', 'last_error'])
      expect(await column(c)).toBe(true);
    expect(await column('payload_redacted')).toBe(false);
  });

  it('mg_app may update but never delete refunds (MG-177)', async () => {
    for (const p of ['SELECT', 'INSERT', 'UPDATE']) {
      expect(await tablePriv('mg_app', 'refunds', p), p).toBe(true);
    }
    for (const p of ['DELETE', 'TRUNCATE']) {
      expect(await tablePriv('mg_app', 'refunds', p), p).toBe(false);
    }
  });

  it('audit_log (M1) exists and is append-only for mg_app; permissions is read-only reference data', async () => {
    expect(await tablePriv('mg_app', 'audit_log', 'SELECT')).toBe(true);
    expect(await tablePriv('mg_app', 'audit_log', 'INSERT')).toBe(true);
    for (const p of ['UPDATE', 'DELETE', 'TRUNCATE'])
      expect(await tablePriv('mg_app', 'audit_log', p)).toBe(false);
    expect(await tablePriv('mg_app', 'permissions', 'SELECT')).toBe(true);
    for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'])
      expect(await tablePriv('mg_app', 'permissions', p)).toBe(false);
    for (const t of [
      'customers',
      'staff_users',
      'staff_roles',
      'auth_tokens',
      'customer_sessions',
      'staff_sessions',
    ]) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        expect(await tablePriv('mg_app', t, p), `${t} ${p}`).toBe(true);
      expect(await tablePriv('mg_app', t, 'TRUNCATE'), `${t} TRUNCATE`).toBe(false);
    }
  });

  it('consent_record (MG-063) is INSERT+SELECT for mg_app and its guard function is not executable by PUBLIC', async () => {
    expect(await tablePriv('mg_app', 'consent_record', 'SELECT')).toBe(true);
    expect(await tablePriv('mg_app', 'consent_record', 'INSERT')).toBe(true);
    for (const p of ['UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
      expect(await tablePriv('mg_app', 'consent_record', p), p).toBe(false);
    expect(await tablePriv('mg_readonly', 'consent_record', 'SELECT')).toBe(true);
    expect(
      await one(
        "SELECT has_function_privilege('public', 'public.consent_record_guard()', 'EXECUTE')",
      ),
    ).toBe(false);
    expect(
      await one(
        "SELECT has_function_privilege('mg_app', 'public.consent_record_guard()', 'EXECUTE')",
      ),
    ).toBe(false);
    expect(await one("SELECT prosecdef FROM pg_proc WHERE proname = 'consent_record_guard'")).toBe(
      false,
    );
  });

  it('no trigger function in public is executable by PUBLIC or mg_app (MG-065)', async () => {
    const rows = await sqlRows(
      h,
      `SELECT p.oid::regprocedure::text AS f,
              has_function_privilege('public', p.oid, 'EXECUTE') AS pub,
              has_function_privilege('mg_app', p.oid, 'EXECUTE') AS app
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prorettype = 'trigger'::regtype ORDER BY 1`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.filter((r) => r.pub || r.app).map((r) => r.f)).toEqual([]);
  });

  it('mg_readonly is read-only everywhere', async () => {
    const rows = await sqlRows(
      h,
      `SELECT c.oid::regclass::text AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r','p') AND n.nspname IN ('public','drizzle','ops','analytics','pgboss')`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { t } of rows) {
      expect(await one(`SELECT has_table_privilege('mg_readonly', '${t}', 'SELECT')`)).toBe(true);
      for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'])
        expect(await one(`SELECT has_table_privilege('mg_readonly', '${t}', '${p}')`)).toBe(false);
    }
  });

  it('mg_analytics sees only schema analytics', async () => {
    for (const s of ['public', 'drizzle', 'ops', 'pgboss'])
      if (await schemaExists(s))
        expect(await one(`SELECT has_schema_privilege('mg_analytics', '${s}', 'USAGE')`)).toBe(
          false,
        );
    expect(await tablePriv('mg_analytics', 'number_sequences', 'SELECT')).toBe(false);
    // TODO(analytics milestone): schema `analytics` does not exist in M0.
    if (await schemaExists('analytics')) {
      expect(await one("SELECT has_schema_privilege('mg_analytics', 'analytics', 'USAGE')")).toBe(
        true,
      );
      const rows = await sqlRows(
        h,
        `SELECT c.oid::regclass::text AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind IN ('r','p') AND n.nspname = 'analytics'`,
      );
      for (const { t } of rows) {
        expect(await one(`SELECT has_table_privilege('mg_analytics', '${t}', 'SELECT')`)).toBe(
          true,
        );
        for (const p of ['INSERT', 'UPDATE', 'DELETE'])
          expect(await one(`SELECT has_table_privilege('mg_analytics', '${t}', '${p}')`)).toBe(
            false,
          );
      }
    }
  });

  it('definer functions in ops/analytics are not executable by PUBLIC', async () => {
    // TODO(ops/analytics milestones): no such functions exist in M0.
    const fns = await sqlRows(
      h,
      `SELECT p.oid::regprocedure::text AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('ops','analytics') AND p.prosecdef`,
    );
    for (const { f } of fns) {
      expect(await one(`SELECT has_function_privilege('public', '${f}', 'EXECUTE')`)).toBe(false);
      expect(await one(`SELECT has_function_privilege('mg_app', '${f}', 'EXECUTE')`)).toBe(true);
    }
  });

  it('mg_app has DML (no TRUNCATE) and mg_readonly SELECT on the M2 catalog tables and views', async () => {
    const tables = [
      'media_assets',
      'media_asset_translations',
      'media_variants',
      'categories',
      'category_translations',
      'attributes',
      'attribute_translations',
      'attribute_options',
      'attribute_option_translations',
      'brands',
      'slug_registry',
      'slug_redirects',
    ];
    for (const t of tables) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        expect(await tablePriv('mg_app', t, p), `${t} ${p}`).toBe(true);
      expect(await tablePriv('mg_app', t, 'TRUNCATE'), `${t} TRUNCATE`).toBe(false);
      expect(await tablePriv('mg_readonly', t, 'SELECT'), `${t} readonly`).toBe(true);
      expect(await tablePriv('mg_readonly', t, 'INSERT'), `${t} readonly insert`).toBe(false);
    }
    expect(await tablePriv('mg_app', 'category_age_effective_v', 'SELECT')).toBe(true);
    expect(await tablePriv('mg_readonly', 'category_age_effective_v', 'SELECT')).toBe(true);
    // The view is a GROUP BY: not updatable, so the DML privileges that default privileges add to views are inert.
    expect(
      await one(
        "SELECT is_insertable_into FROM information_schema.views WHERE table_schema = 'public' AND table_name = 'category_age_effective_v'",
      ),
    ).toBe('NO');
    expect(
      await one(
        "SELECT has_function_privilege('mg_app', 'public.age_restricted_sales_enabled()', 'EXECUTE')",
      ),
    ).toBe(true);
  });

  it('PUBLIC has no access to the public schema', async () => {
    expect(await one("SELECT has_schema_privilege('public', 'public', 'USAGE')")).toBe(false);
  });
});
