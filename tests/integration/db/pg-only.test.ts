import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { runMigrations } from '@/db/migrate';
import { sqlRows, sqlState, testDatabaseUrl } from './helpers';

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

/** MG-049: identity guards that need real concurrency or real roles (PGlite is single-connection). */
describe.skipIf(!url)('identity guards (real PostgreSQL)', () => {
  let h: DbHandle;
  let appHandle: DbHandle | undefined;
  const appUrl = process.env.TEST_APP_DATABASE_URL;
  const tag = `${Date.now()}`;
  const staffIds: string[] = [];

  beforeAll(async () => {
    h = await createDb(url!, { poolMax: 6 });
    await runMigrations(h);
    if (appUrl) appHandle = await createDb(appUrl, { poolMax: 2 });
  });
  afterAll(async () => {
    // Test cleanup only: the last-Owner guard would (rightly) refuse to delete the final active Owner.
    const conn = await h.runner();
    try {
      await conn.run('ALTER TABLE staff_users DISABLE TRIGGER staff_users_last_owner_del_ck');
      if (staffIds.length > 0)
        await conn.run(
          `DELETE FROM staff_users WHERE id IN (${staffIds.map((i) => `'${i}'`).join(',')})`,
        );
      await conn.run('ALTER TABLE staff_users ENABLE TRIGGER staff_users_last_owner_del_ck');
    } finally {
      await conn.release();
    }
    await appHandle?.close();
    await h.close();
  });

  async function newOwner(label: string): Promise<string> {
    const [row] = await sqlRows(
      h,
      `INSERT INTO staff_users (email, password_hash, full_name, role_id, status)
       SELECT 'own-${label}-${tag}@example.invalid', 'phc', 'Owner', id, 'active' FROM staff_roles WHERE is_owner
       RETURNING id::text AS id`,
    );
    const id = String(row?.id);
    staffIds.push(id);
    return id;
  }

  it('two concurrent transactions removing different Owners cannot both commit (last Owner stays)', async () => {
    // Make sure exactly these two are the active Owners.
    const a = await newOwner('a');
    const b = await newOwner('b');
    await sqlRows(
      h,
      `UPDATE staff_users SET status = 'disabled' WHERE status = 'active' AND id NOT IN ('${a}','${b}')
         AND role_id = (SELECT id FROM staff_roles WHERE is_owner)`,
    );
    const c1 = await h.runner();
    const c2 = await h.runner();
    try {
      await c1.run('BEGIN');
      await c2.run('BEGIN');
      await c1.run(`UPDATE staff_users SET status = 'disabled' WHERE id = '${a}'`);
      await c2.run(`UPDATE staff_users SET status = 'disabled' WHERE id = '${b}'`);
      const settle = (c: typeof c1) =>
        c.run('COMMIT').then(
          () => 'committed',
          async (e: unknown) => {
            await c.run('ROLLBACK').catch(() => undefined);
            return (e as { code?: string }).code ?? 'error';
          },
        );
      const results = await Promise.all([settle(c1), settle(c2)]);
      expect(results.filter((r) => r === 'committed')).toHaveLength(1);
      expect(results.filter((r) => r === '23514')).toHaveLength(1);
      const [left] = await sqlRows(
        h,
        `SELECT count(*)::int AS n FROM staff_users WHERE status = 'active' AND id IN ('${a}','${b}')`,
      );
      expect(left?.n).toBe(1);
    } finally {
      await c1.release();
      await c2.release();
    }
  });

  /** Runs two concurrent transactions at `level`, each removing one Owner; returns each commit outcome. */
  async function racingRemoval(level: string, a: string, b: string): Promise<string[]> {
    const c1 = await h.runner();
    const c2 = await h.runner();
    const code = (e: unknown) => (e as { code?: string }).code ?? 'error';
    const attempt = async (c: typeof c1, id: string): Promise<string> => {
      try {
        await c.run(`BEGIN ISOLATION LEVEL ${level}`);
        await c.run('SELECT count(*) FROM staff_users'); // take the snapshot before the other side commits
        await c.run(`UPDATE staff_users SET status = 'disabled' WHERE id = '${id}'`);
        return 'ready';
      } catch (e) {
        await c.run('ROLLBACK').catch(() => undefined);
        return code(e);
      }
    };
    const settle = async (c: typeof c1, state: string): Promise<string> => {
      if (state !== 'ready') return state;
      try {
        await c.run('COMMIT');
        return 'committed';
      } catch (e) {
        await c.run('ROLLBACK').catch(() => undefined);
        return code(e);
      }
    };
    try {
      const [s1, s2] = await Promise.all([attempt(c1, a), attempt(c2, b)]);
      return await Promise.all([settle(c1, s1), settle(c2, s2)]);
    } finally {
      await c1.release();
      await c2.release();
    }
  }

  async function twoActiveOwners(): Promise<[string, string]> {
    const a = await newOwner(`x${staffIds.length}`);
    const b = await newOwner(`y${staffIds.length}`);
    await sqlRows(
      h,
      `UPDATE staff_users SET status = 'disabled' WHERE status = 'active' AND id NOT IN ('${a}','${b}')
         AND role_id = (SELECT id FROM staff_roles WHERE is_owner)`,
    );
    return [a, b];
  }
  const activeOf = async (a: string, b: string) =>
    Number(
      (
        await sqlRows(
          h,
          `SELECT count(*)::int AS n FROM staff_users WHERE status = 'active' AND id IN ('${a}','${b}')`,
        )
      )[0]?.n,
    );

  it('REPEATABLE READ removal of an Owner is refused (25000): both racing removals fail, 2 Owners remain', async () => {
    const [a, b] = await twoActiveOwners();
    expect(await racingRemoval('REPEATABLE READ', a, b)).toEqual(['25000', '25000']);
    expect(await activeOf(a, b)).toBe(2);
  });

  it('SERIALIZABLE racing removals: one commits, the other fails with 40001, 1 Owner remains', async () => {
    const [a, b] = await twoActiveOwners();
    const results = await racingRemoval('SERIALIZABLE', a, b);
    expect(results.filter((r) => r === 'committed')).toHaveLength(1);
    expect(results.filter((r) => r === '40001')).toHaveLength(1);
    expect(await activeOf(a, b)).toBe(1);
  });

  it.skipIf(!appUrl)(
    'mg_app cannot create system or Owner roles (55000) but can create ordinary ones',
    async () => {
      const app = appHandle!;
      expect(
        await sqlState(
          app,
          `INSERT INTO staff_roles (name, is_system) VALUES ('Sys ${tag}', true)`,
        ),
      ).toBe('55000');
      expect(
        await sqlState(
          app,
          `INSERT INTO staff_roles (name, is_system, is_owner) VALUES ('Own ${tag}', true, true)`,
        ),
      ).toBe('55000');
      expect(
        await sqlState(app, `INSERT INTO staff_roles (name) VALUES ('Plain ${tag}')`),
      ).toBeNull();
      expect(await sqlState(app, `DELETE FROM staff_roles WHERE name = 'Plain ${tag}'`)).toBeNull();
    },
  );

  it.skipIf(!appUrl)(
    'mg_app: INSERT+SELECT on audit_log works; UPDATE/DELETE/TRUNCATE give 42501',
    async () => {
      const app = appHandle!;
      const mark = `probe.${tag}`;
      expect(
        await sqlState(
          app,
          `INSERT INTO audit_log (actor_type, action) VALUES ('system', '${mark}')`,
        ),
      ).toBeNull();
      expect((await sqlRows(app, `SELECT id FROM audit_log WHERE action = '${mark}'`)).length).toBe(
        1,
      );
      expect(
        await sqlState(app, `UPDATE audit_log SET action = 'x' WHERE action = '${mark}'`),
      ).toBe('42501');
      expect(await sqlState(app, `DELETE FROM audit_log WHERE action = '${mark}'`)).toBe('42501');
      expect(await sqlState(app, 'TRUNCATE audit_log')).toBe('42501');
    },
  );

  it.skipIf(!appUrl)(
    'mg_app: reads the permission catalog but cannot change it; role guards still apply',
    async () => {
      const app = appHandle!;
      expect((await sqlRows(app, 'SELECT code FROM permissions')).length).toBeGreaterThan(20);
      expect(await sqlState(app, "INSERT INTO permissions (code) VALUES ('rogue.perm')")).toBe(
        '42501',
      );
      expect(await sqlState(app, "DELETE FROM permissions WHERE code = 'audit.read'")).toBe(
        '42501',
      );
      expect(await sqlState(app, "DELETE FROM staff_roles WHERE name = 'Manager'")).toBe('55000');
      expect(await sqlState(app, 'TRUNCATE staff_roles')).toBe('42501');
    },
  );

  it.skipIf(!appUrl)(
    'mg_app: consent_record INSERT+SELECT work; UPDATE/DELETE/TRUNCATE give 42501 (grants, before the guard)',
    async () => {
      const app = appHandle!;
      const v = '0197a000-0000-7000-8000-0000000000aa';
      expect(
        await sqlState(
          app,
          `INSERT INTO consent_record (visitor_id, purpose, granted, notice_version, source)
           VALUES ('${v}', 'analytics', true, 'v1', 'banner')`,
        ),
      ).toBeNull();
      expect(
        (await sqlRows(app, `SELECT id FROM consent_record WHERE visitor_id = '${v}'`)).length,
      ).toBeGreaterThanOrEqual(1);
      expect(
        await sqlState(app, `UPDATE consent_record SET granted = false WHERE visitor_id = '${v}'`),
      ).toBe('42501');
      expect(await sqlState(app, `DELETE FROM consent_record WHERE visitor_id = '${v}'`)).toBe(
        '42501',
      );
      expect(await sqlState(app, 'TRUNCATE consent_record')).toBe('42501');
    },
  );

  it('consent_record guard on real PG: owner UPDATE and unflagged DELETE give 55000; flagged owner DELETE works', async () => {
    const v = '0197a000-0000-7000-8000-0000000000bb';
    await sqlRows(
      h,
      `INSERT INTO consent_record (visitor_id, purpose, granted, notice_version, source)
       VALUES ('${v}', 'analytics', true, 'v1', 'banner')`,
    );
    expect(
      await sqlState(h, `UPDATE consent_record SET granted = false WHERE visitor_id = '${v}'`),
    ).toBe('55000');
    expect(await sqlState(h, `DELETE FROM consent_record WHERE visitor_id = '${v}'`)).toBe('55000');
    expect(await sqlState(h, 'TRUNCATE consent_record')).toBe('55000');
    const c = await h.runner();
    try {
      await c.run('BEGIN');
      await c.run("SELECT set_config('mg.purge_ctx', 'consent_retention', true)");
      await c.run(`DELETE FROM consent_record WHERE visitor_id = '${v}'`);
      await c.run('COMMIT');
    } finally {
      await c.release();
    }
    expect(await sqlRows(h, `SELECT 1 FROM consent_record WHERE visitor_id = '${v}'`)).toHaveLength(
      0,
    );
  });

  // mg_owner has no CREATEROLE and cannot SET ROLE to another login, so the non-owner is the real mg_app login.
  // DELETE is granted to it only for the duration of the test (committed, because a second connection cannot see an
  // uncommitted GRANT) and revoked in `finally`; the pg-shared-db project runs these files serially.
  it.skipIf(!appUrl)(
    'consent_record guard on real PG: a non-owner holding DELETE with the purge flag set still gets 55000 (MG-065)',
    async () => {
      const v = '0197a000-0000-7000-8000-0000000000cc';
      await sqlRows(
        h,
        `INSERT INTO consent_record (visitor_id, purpose, granted, notice_version, source)
         VALUES ('${v}', 'analytics', true, 'v1', 'banner')`,
      );
      await sqlRows(h, 'GRANT DELETE ON consent_record TO mg_app');
      let state: string | undefined;
      const c = await appHandle!.runner();
      try {
        await c.run('BEGIN');
        await c.run("SELECT set_config('mg.purge_ctx', 'consent_retention', true)");
        try {
          await c.run(`DELETE FROM consent_record WHERE visitor_id = '${v}'`);
        } catch (e) {
          state = (e as { code?: string }).code;
        }
      } finally {
        await c.run('ROLLBACK').catch(() => undefined);
        await c.release();
        await sqlRows(h, 'REVOKE DELETE ON consent_record FROM mg_app');
      }
      expect(state).toBe('55000');
      expect(
        await sqlRows(h, `SELECT 1 FROM consent_record WHERE visitor_id = '${v}'`),
      ).toHaveLength(1);
      expect(
        await sqlRows(
          h,
          "SELECT 1 WHERE has_table_privilege('mg_app', 'public.consent_record', 'DELETE')",
        ),
      ).toHaveLength(0);
    },
  );
});

describe.skipIf(!url)('catalog slug registry concurrency (real PostgreSQL)', () => {
  let h: DbHandle;
  const tag = `${Date.now()}`;
  const categoryIds: string[] = [];

  beforeAll(async () => {
    h = await createDb(url!, { poolMax: 20 });
    await runMigrations(h);
  });
  afterAll(async () => {
    // Test cleanup: cascades remove translations, registry and redirect rows.
    if (categoryIds.length > 0) {
      const list = categoryIds.map((id) => `'${id}'`).join(',');
      await sqlRows(h, `UPDATE categories SET parent_id = NULL WHERE id IN (${list})`);
      await sqlRows(h, `DELETE FROM categories WHERE id IN (${list})`);
    }
    await h.close();
  });

  it('20 parallel claims of one slug by 20 categories in two locales: exactly one category wins', async () => {
    const slug = `race-${tag}`;
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      const [r] = await sqlRows(
        h,
        'INSERT INTO categories DEFAULT VALUES RETURNING id::text AS id',
      );
      ids.push(String(r?.id));
    }
    categoryIds.push(...ids);
    const claim = (id: string, i: number) =>
      sqlState(
        h,
        `INSERT INTO category_translations (category_id, locale, name, slug, search_name)
         VALUES ('${id}', '${i % 2 === 0 ? 'az' : 'en'}', 'Race', '${slug}', 'race')`,
      );
    const states = await Promise.all(ids.map(claim));
    // The winner may take both locales only if it was one of the 20 (each category claims once here).
    expect(states.filter((s) => s === null)).toHaveLength(1);
    expect(states.filter((s) => s === '23505')).toHaveLength(19);
    expect(
      await sqlRows(
        h,
        `SELECT 1 FROM slug_registry WHERE entity_type = 'category' AND slug = '${slug}'`,
      ),
    ).toHaveLength(1);
  });

  it('two concurrent category moves cannot create a cycle', async () => {
    const mk = async (parent: string | null) => {
      const [r] = await sqlRows(
        h,
        `INSERT INTO categories (parent_id) VALUES (${parent ? `'${parent}'` : 'NULL'}) RETURNING id::text AS id`,
      );
      categoryIds.push(String(r?.id));
      return String(r?.id);
    };
    const a = await mk(null);
    const b = await mk(null);
    const move = (id: string, parent: string) =>
      sqlState(h, `UPDATE categories SET parent_id = '${parent}' WHERE id = '${id}'`);
    const states = await Promise.all([move(a, b), move(b, a)]);
    expect(states.filter((s) => s === null)).toHaveLength(1);
    expect(states.filter((s) => s === '23514')).toHaveLength(1);
  });
});
