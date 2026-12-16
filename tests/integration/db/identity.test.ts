import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate';
import { PERMISSION_CODES, SYSTEM_ROLES } from '@/db/seed/catalog';
import { runSeeds } from '@/db/seed';
import { createEmptyDb, createMigratedDb, sqlRows, sqlState } from './helpers';

/** M1 identity migration 0003 (MG-049): constraints, guard triggers, append-only audit_log, reference data. */
const CHECK = '23514';
const UNIQUE = '23505';
const FK = '23503';
const RESTRICT = '23001'; // ON DELETE RESTRICT
const GUARD = '55000';

const hash = (byte = 'ab') => `decode('${byte.repeat(32)}', 'hex')`;
let n = 0;
const uniq = () => String(++n).padStart(6, '0');

let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

const one = async (q: string) => Object.values((await sqlRows(h, q))[0] ?? {})[0];

async function customer(extra = ''): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at${extra ? ', ' + extra.split('=>')[0] : ''})
     VALUES ('c${uniq()}@example.invalid', 'phc', 'Test Customer', now()${extra ? ', ' + extra.split('=>')[1] : ''}) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}
const roleId = async (name: string) =>
  String(await one(`SELECT id::text FROM staff_roles WHERE name = '${name}'`));
async function staff(role = 'Support', status = 'active'): Promise<string> {
  const rid = await roleId(role);
  const pw = status === 'invited' ? 'NULL' : "'phc'";
  const rows = await sqlRows(
    h,
    `INSERT INTO staff_users (email, password_hash, full_name, role_id, status)
     VALUES ('s${uniq()}@example.invalid', ${pw}, 'Test Staff', '${rid}', '${status}') RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}

describe('migration 0003 apply paths', () => {
  it('applies on top of a database that is at the 0002 state and keeps existing data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-0002-'));
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
    const full = journal.entries;
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: full.slice(0, 3) }));

    const db = await createEmptyDb();
    try {
      const first = await runMigrations(db, { dir: `${dir}/` });
      expect(first.applied).toHaveLength(3);
      await sqlRows(
        db,
        "UPDATE store_settings SET value = '77'::jsonb WHERE key = 'cart.max_lines'",
      );
      const second = await runMigrations(db); // real journal: 0003 and every later migration are pending
      expect(second.applied).toEqual(full.slice(3).map((e) => e.tag));
      expect(second.alreadyApplied).toBe(3);
      const [kept] = await sqlRows(
        db,
        "SELECT value FROM store_settings WHERE key = 'cart.max_lines'",
      );
      expect(kept?.value).toBe(77);
      const [roles] = await sqlRows(db, 'SELECT count(*)::int AS n FROM staff_roles');
      expect(roles?.n).toBe(SYSTEM_ROLES.length);
    } finally {
      await db.close();
    }
  });
});

describe('reference data', () => {
  it('permissions table equals the code catalog exactly', async () => {
    const rows = await sqlRows(h, 'SELECT code FROM permissions ORDER BY code');
    expect(rows.map((r) => r.code)).toEqual([...PERMISSION_CODES].sort());
  });

  it('system roles and their permission rows equal the code definitions; Owner has none', async () => {
    const roles = await sqlRows(
      h,
      'SELECT name::text AS name, is_system, is_owner FROM staff_roles ORDER BY name',
    );
    expect(roles).toEqual(
      SYSTEM_ROLES.map((r) => ({ name: r.name, is_system: true, is_owner: r.isOwner })).sort(
        (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
      ),
    );
    for (const r of SYSTEM_ROLES) {
      const rows = await sqlRows(
        h,
        `SELECT permission_code AS c FROM staff_role_permissions p JOIN staff_roles r ON r.id = p.role_id
         WHERE r.name = '${r.name}' ORDER BY 1`,
      );
      expect(
        rows.map((x) => x.c),
        r.name,
      ).toEqual([...r.permissions].sort());
    }
    expect(SYSTEM_ROLES.find((r) => r.name === 'Owner')?.permissions).toEqual([]);
    const manager = SYSTEM_ROLES.find((r) => r.name === 'Manager')?.permissions ?? [];
    expect(manager).not.toContain('staff.manage');
    expect(manager).not.toContain('settings.write');
    expect(manager).toHaveLength(PERMISSION_CODES.length - 2);
  });

  it('seeds no staff or customer accounts and no credentials (ADR-018)', async () => {
    expect(await one('SELECT count(*)::int FROM staff_users')).toBe(0);
    expect(await one('SELECT count(*)::int FROM customers')).toBe(0);
  });

  it('permission code format is enforced', async () => {
    expect(await sqlState(h, "INSERT INTO permissions (code) VALUES ('Bad.Code')")).toBe(CHECK);
    expect(await sqlState(h, "INSERT INTO permissions (code) VALUES ('nodot')")).toBe(CHECK);
  });

  it('identity seed is idempotent and does not re-apply over later role edits', async () => {
    const support = await roleId('Support');
    await sqlRows(
      h,
      `DELETE FROM staff_role_permissions WHERE role_id = '${support}' AND permission_code = 'customers.read'`,
    );
    const names = await runSeeds(h.db, { appEnv: 'test' });
    expect(names).toEqual(['platform', 'identity', 'discovery', 'delivery']);
    expect(await one('SELECT count(*)::int FROM permissions')).toBe(PERMISSION_CODES.length);
    expect(await one('SELECT count(*)::int FROM staff_roles')).toBe(SYSTEM_ROLES.length);
    expect(
      await one(
        `SELECT count(*)::int FROM staff_role_permissions WHERE role_id = '${support}' AND permission_code = 'customers.read'`,
      ),
    ).toBe(0);
    await sqlRows(
      h,
      `INSERT INTO staff_role_permissions VALUES ('${support}', 'customers.read') ON CONFLICT DO NOTHING`,
    );
  });
});

describe('customers', () => {
  it('email is unique case-insensitively and capped at 254 chars', async () => {
    await sqlRows(
      h,
      "INSERT INTO customers (email, password_hash, full_name, terms_accepted_at) VALUES ('Ana@Example.invalid', 'p', 'Ana', now())",
    );
    expect(
      await sqlState(
        h,
        "INSERT INTO customers (email, password_hash, full_name, terms_accepted_at) VALUES ('ana@EXAMPLE.invalid', 'p', 'Ana', now())",
      ),
    ).toBe(UNIQUE);
    expect(
      await sqlState(
        h,
        `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at) VALUES ('${'a'.repeat(250)}@e.io', 'p', 'Ana', now())`,
      ),
    ).toBe(CHECK);
  });

  it('validates phone (E.164), name length, status, consent timestamp and locale FK', async () => {
    const ins = (cols: string, vals: string) =>
      `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at, ${cols}) VALUES ('v${uniq()}@e.io', 'p', 'N', now(), ${vals})`;
    expect(await sqlState(h, ins('phone', "'+994501234567'"))).toBeNull();
    expect(await sqlState(h, ins('phone', "'0501234567'"))).toBe(CHECK);
    expect(await sqlState(h, ins('phone', "'+0123456789'"))).toBe(CHECK);
    expect(await sqlState(h, ins('status', "'banned'"))).toBe(CHECK);
    expect(await sqlState(h, ins('marketing_consent', 'true'))).toBe(CHECK);
    expect(
      await sqlState(h, ins('marketing_consent, marketing_consent_at', 'true, now()')),
    ).toBeNull();
    expect(await sqlState(h, ins('preferred_locale', "'de'"))).toBe(FK); // unseeded locale
    expect(
      await sqlState(
        h,
        "INSERT INTO customers (email, password_hash, full_name, terms_accepted_at) VALUES ('empty@e.io', 'p', '', now())",
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        "INSERT INTO customers (email, password_hash, full_name) VALUES ('t@e.io', 'p', 'N')",
      ),
    ).toBe('23502');
  });

  it('anonymised status requires anonymised_at and no password hash, and vice versa', async () => {
    const base = (status: string, at: string, pw: string) =>
      `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at, status, anonymised_at) VALUES ('a${uniq()}@e.io', ${pw}, 'N', now(), '${status}', ${at})`;
    expect(await sqlState(h, base('anonymised', 'now()', 'NULL'))).toBeNull();
    expect(await sqlState(h, base('anonymised', 'NULL', 'NULL'))).toBe(CHECK);
    expect(await sqlState(h, base('anonymised', 'now()', "'p'"))).toBe(CHECK);
    expect(await sqlState(h, base('active', 'now()', "'p'"))).toBe(CHECK);
    expect(await sqlState(h, base('active', 'NULL', 'NULL'))).toBe(CHECK); // NULL hash only when anonymised
  });

  it('bumps version and updated_at on every update', async () => {
    const id = await customer();
    await sqlRows(h, `UPDATE customers SET full_name = 'Renamed' WHERE id = '${id}'`);
    await sqlRows(h, `UPDATE customers SET full_name = 'Renamed 2' WHERE id = '${id}'`);
    expect(await one(`SELECT version FROM customers WHERE id = '${id}'`)).toBe(3);
  });
});

describe('customer_addresses', () => {
  const addr = (cid: string, extra = '') =>
    `INSERT INTO customer_addresses (customer_id, recipient_name, phone, city, street_line${extra ? ', ' + extra.split('=>')[0] : ''})
     VALUES ('${cid}', 'R', '+994501234567', 'Baku', 'Street 1'${extra ? ', ' + extra.split('=>')[1] : ''})`;

  it('allows at most one default per customer', async () => {
    const a = await customer();
    const b = await customer();
    expect(await sqlState(h, addr(a, 'is_default=>true'))).toBeNull();
    expect(await sqlState(h, addr(a, 'is_default=>true'))).toBe(UNIQUE);
    expect(await sqlState(h, addr(a))).toBeNull();
    expect(await sqlState(h, addr(b, 'is_default=>true'))).toBeNull();
  });

  it('caps addresses at 10 per customer (check_violation) and is per customer', async () => {
    const a = await customer();
    const b = await customer();
    for (let i = 0; i < 10; i++) expect(await sqlState(h, addr(a))).toBeNull();
    expect(await sqlState(h, addr(a))).toBe(CHECK);
    expect(await sqlState(h, addr(b))).toBeNull();
  });

  it('validates phone and text limits, cascades on customer delete, maintains updated_at', async () => {
    const a = await customer();
    expect(await sqlState(h, addr(a).replace('+994501234567', '12345'))).toBe(CHECK);
    expect(await sqlState(h, addr(a, `notes=>'${'x'.repeat(301)}'`))).toBe(CHECK);
    expect(await sqlState(h, addr(a, `label=>'${'x'.repeat(61)}'`))).toBe(CHECK);
    await sqlRows(h, addr(a));
    await sqlRows(h, `UPDATE customer_addresses SET city = 'Ganja' WHERE customer_id = '${a}'`);
    expect(
      await one(
        `SELECT updated_at >= created_at FROM customer_addresses WHERE customer_id = '${a}' LIMIT 1`,
      ),
    ).toBe(true);
    await sqlRows(h, `DELETE FROM customers WHERE id = '${a}'`);
    expect(
      await one(`SELECT count(*)::int FROM customer_addresses WHERE customer_id = '${a}'`),
    ).toBe(0);
  });
});

describe('sessions (customer and staff)', () => {
  it('requires a 32-byte unique token hash and idle expiry <= absolute expiry', async () => {
    const c = await customer();
    const ins = (
      hashExpr: string,
      idle = "now() + interval '30 days'",
      abs = "now() + interval '90 days'",
    ) =>
      `INSERT INTO customer_sessions (customer_id, token_hash, expires_at, absolute_expires_at) VALUES ('${c}', ${hashExpr}, ${idle}, ${abs})`;
    expect(await sqlState(h, ins(hash('01')))).toBeNull();
    expect(await sqlState(h, ins(hash('01')))).toBe(UNIQUE);
    expect(await sqlState(h, ins("decode('abcd','hex')"))).toBe(CHECK);
    expect(await sqlState(h, ins(hash('02'), "now() + interval '91 days'"))).toBe(CHECK);
    expect(
      await sqlState(h, ins(hash('03'), "now() + interval '1 day'", "now() + interval '1 day'")),
    ).toBeNull();
  });

  it('staff sessions: same rules plus partial-session column, cascade with the staff user', async () => {
    const s = await staff();
    const ins = (hashExpr: string, idle: string) =>
      `INSERT INTO staff_sessions (staff_user_id, token_hash, expires_at, absolute_expires_at) VALUES ('${s}', ${hashExpr}, ${idle}, now() + interval '12 hours')`;
    expect(await sqlState(h, ins(hash('11'), "now() + interval '30 minutes'"))).toBeNull();
    expect(await sqlState(h, ins(hash('12'), "now() + interval '13 hours'"))).toBe(CHECK);
    expect(
      await one(
        `SELECT two_factor_verified_at IS NULL FROM staff_sessions WHERE staff_user_id = '${s}'`,
      ),
    ).toBe(true);
    await sqlRows(h, `DELETE FROM staff_users WHERE id = '${s}'`);
    expect(await one(`SELECT count(*)::int FROM staff_sessions WHERE staff_user_id = '${s}'`)).toBe(
      0,
    );
  });
});

describe('staff_roles guards (G-9)', () => {
  it('system roles cannot be deleted, not even by the table owner', async () => {
    for (const name of ['Owner', 'Manager', 'Support'])
      expect(await sqlState(h, `DELETE FROM staff_roles WHERE name = '${name}'`)).toBe(GUARD);
  });

  it('is_owner and is_system are immutable; the Owner row cannot be renamed', async () => {
    expect(await sqlState(h, "UPDATE staff_roles SET is_owner = false WHERE name = 'Owner'")).toBe(
      GUARD,
    );
    expect(await sqlState(h, "UPDATE staff_roles SET is_system = false WHERE name = 'Owner'")).toBe(
      GUARD,
    );
    expect(await sqlState(h, "UPDATE staff_roles SET name = 'Boss' WHERE name = 'Owner'")).toBe(
      GUARD,
    );
    expect(await sqlState(h, "UPDATE staff_roles SET name = 'OWNER' WHERE name = 'Owner'")).toBe(
      GUARD,
    );
    expect(await sqlState(h, "UPDATE staff_roles SET is_owner = true WHERE name = 'Manager'")).toBe(
      GUARD,
    );
    expect(
      await sqlState(h, "UPDATE staff_roles SET is_system = false WHERE name = 'Manager'"),
    ).toBe(GUARD);
  });

  it('exactly one Owner role; is_owner needs is_system; custom roles are free to edit and delete', async () => {
    expect(
      await sqlState(
        h,
        "INSERT INTO staff_roles (name, is_owner, is_system) VALUES ('Owner 2', true, true)",
      ),
    ).toBe(UNIQUE);
    expect(
      await sqlState(h, "INSERT INTO staff_roles (name, is_owner) VALUES ('Fake', true)"),
    ).toBe(CHECK);
    expect(await sqlState(h, "INSERT INTO staff_roles (name) VALUES ('manager')")).toBe(UNIQUE); // citext
    expect(await sqlState(h, "INSERT INTO staff_roles (name) VALUES ('Custom')")).toBeNull();
    expect(
      await sqlState(
        h,
        "UPDATE staff_roles SET name = 'Custom 2', description = 'd' WHERE name = 'Custom'",
      ),
    ).toBeNull();
    expect(
      await sqlState(h, "UPDATE staff_roles SET description = 'Edited' WHERE name = 'Manager'"),
    ).toBeNull();
    expect(await sqlState(h, "DELETE FROM staff_roles WHERE name = 'Custom 2'")).toBeNull();
    expect(await sqlState(h, `INSERT INTO staff_roles (name) VALUES ('${'x'.repeat(61)}')`)).toBe(
      CHECK,
    );
  });

  it('role update bumps version', async () => {
    await sqlRows(h, "UPDATE staff_roles SET description = 'Support v2' WHERE name = 'Support'");
    expect(
      await one("SELECT version FROM staff_roles WHERE name = 'Support'"),
    ).toBeGreaterThanOrEqual(2);
  });
});

describe('staff_role_permissions guards', () => {
  it('rejects INSERT, UPDATE and DELETE on the Owner role', async () => {
    const owner = await roleId('Owner');
    expect(
      await sqlState(h, `INSERT INTO staff_role_permissions VALUES ('${owner}', 'catalog.read')`),
    ).toBe(GUARD);
    const support = await roleId('Support');
    // moving a row onto Owner (UPDATE NEW.role_id) is rejected too
    expect(
      await sqlState(
        h,
        `UPDATE staff_role_permissions SET role_id = '${owner}' WHERE role_id = '${support}' AND permission_code = 'orders.read'`,
      ),
    ).toBe(GUARD);
    expect(
      await sqlState(h, `DELETE FROM staff_role_permissions WHERE role_id = '${owner}'`),
    ).toBeNull(); // no rows: nothing to reject
  });

  it('a row of the Owner role cannot exist to be updated or deleted (trigger covers OLD side)', async () => {
    const owner = await roleId('Owner');
    // Plant a row bypassing the trigger as a superuser would, then prove UPDATE/DELETE are still blocked.
    await sqlRows(
      h,
      'ALTER TABLE staff_role_permissions DISABLE TRIGGER staff_role_permissions_guard_owner',
    );
    await sqlRows(h, `INSERT INTO staff_role_permissions VALUES ('${owner}', 'audit.read')`);
    await sqlRows(
      h,
      'ALTER TABLE staff_role_permissions ENABLE TRIGGER staff_role_permissions_guard_owner',
    );
    expect(
      await sqlState(
        h,
        `UPDATE staff_role_permissions SET permission_code = 'catalog.read' WHERE role_id = '${owner}'`,
      ),
    ).toBe(GUARD);
    expect(await sqlState(h, `DELETE FROM staff_role_permissions WHERE role_id = '${owner}'`)).toBe(
      GUARD,
    );
    await sqlRows(
      h,
      'ALTER TABLE staff_role_permissions DISABLE TRIGGER staff_role_permissions_guard_owner',
    );
    await sqlRows(h, `DELETE FROM staff_role_permissions WHERE role_id = '${owner}'`);
    await sqlRows(
      h,
      'ALTER TABLE staff_role_permissions ENABLE TRIGGER staff_role_permissions_guard_owner',
    );
  });

  it('other roles can be edited; unknown permission codes are rejected (FK RESTRICT)', async () => {
    const custom = String(
      (
        await sqlRows(
          h,
          "INSERT INTO staff_roles (name) VALUES ('Perm test') RETURNING id::text AS id",
        )
      )[0]?.id,
    );
    expect(
      await sqlState(h, `INSERT INTO staff_role_permissions VALUES ('${custom}', 'catalog.read')`),
    ).toBeNull();
    expect(
      await sqlState(h, `INSERT INTO staff_role_permissions VALUES ('${custom}', 'nope.nope')`),
    ).toBe(FK);
    expect(await sqlState(h, "DELETE FROM permissions WHERE code = 'catalog.read'")).toBe(RESTRICT);
    expect(await sqlState(h, `DELETE FROM staff_roles WHERE id = '${custom}'`)).toBeNull(); // cascades
    expect(
      await one(`SELECT count(*)::int FROM staff_role_permissions WHERE role_id = '${custom}'`),
    ).toBe(0);
  });
});

describe('staff_users', () => {
  it('status rules: invited may lack a password, active/disabled may not', async () => {
    const rid = await roleId('Support');
    const ins = (status: string, pw: string) =>
      `INSERT INTO staff_users (email, password_hash, full_name, role_id, status) VALUES ('u${uniq()}@e.io', ${pw}, 'N', '${rid}', '${status}')`;
    expect(await sqlState(h, ins('invited', 'NULL'))).toBeNull();
    expect(await sqlState(h, ins('active', 'NULL'))).toBe(CHECK);
    expect(await sqlState(h, ins('disabled', 'NULL'))).toBe(CHECK);
    expect(await sqlState(h, ins('active', "'phc'"))).toBeNull();
    expect(await sqlState(h, ins('suspended', "'phc'"))).toBe(CHECK);
  });

  it('TOTP columns: secret and key id travel together; enabled needs a secret', async () => {
    const id = await staff();
    expect(
      await sqlState(
        h,
        `UPDATE staff_users SET totp_secret_enc = ${hash('cd')} WHERE id = '${id}'`,
      ),
    ).toBe(CHECK);
    expect(await sqlState(h, `UPDATE staff_users SET totp_key_id = 1 WHERE id = '${id}'`)).toBe(
      CHECK,
    );
    expect(
      await sqlState(h, `UPDATE staff_users SET totp_enabled_at = now() WHERE id = '${id}'`),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        `UPDATE staff_users SET totp_secret_enc = ${hash('cd')}, totp_key_id = 1, totp_enabled_at = now(), totp_last_used_step = 59000000 WHERE id = '${id}'`,
      ),
    ).toBeNull();
    expect(
      await sqlState(
        h,
        `UPDATE staff_users SET totp_secret_enc = NULL, totp_key_id = NULL, totp_enabled_at = NULL WHERE id = '${id}'`,
      ),
    ).toBeNull();
  });

  it('email is case-insensitively unique; role is RESTRICT; invited_by is SET NULL', async () => {
    const a = await staff('Manager');
    await sqlRows(
      h,
      "UPDATE staff_users SET email = 'Boss@Example.invalid' WHERE id = '" + a + "'",
    );
    expect(
      await sqlState(
        h,
        `INSERT INTO staff_users (email, password_hash, full_name, role_id, status) VALUES ('boss@example.INVALID', 'p', 'N', '${await roleId('Support')}', 'active')`,
      ),
    ).toBe(UNIQUE);
    const rid = await roleId('Support');
    const b = String(
      (
        await sqlRows(
          h,
          `INSERT INTO staff_users (email, password_hash, full_name, role_id, status, invited_by_staff_id) VALUES ('inv${uniq()}@e.io', 'p', 'N', '${rid}', 'active', '${a}') RETURNING id::text AS id`,
        )
      )[0]?.id,
    );
    await sqlRows(h, `DELETE FROM staff_users WHERE id = '${a}'`);
    expect(await one(`SELECT invited_by_staff_id IS NULL FROM staff_users WHERE id = '${b}'`)).toBe(
      true,
    );
    const custom = String(
      (
        await sqlRows(
          h,
          "INSERT INTO staff_roles (name) VALUES ('In use') RETURNING id::text AS id",
        )
      )[0]?.id,
    );
    await sqlRows(
      h,
      `INSERT INTO staff_users (email, password_hash, full_name, role_id, status) VALUES ('r${uniq()}@e.io', 'p', 'N', '${custom}', 'active')`,
    );
    expect(await sqlState(h, `DELETE FROM staff_roles WHERE id = '${custom}'`)).toBe(RESTRICT);
  });

  it('store_settings.updated_by_staff_id references staff_users and is SET NULL on delete', async () => {
    const s = await staff();
    expect(
      await sqlState(
        h,
        "UPDATE store_settings SET updated_by_staff_id = '0192e9a0-0000-7000-8000-00000000dead' WHERE key = 'cart.max_lines'",
      ),
    ).toBe(FK);
    await sqlRows(
      h,
      `UPDATE store_settings SET updated_by_staff_id = '${s}' WHERE key = 'cart.max_lines'`,
    );
    await sqlRows(h, `DELETE FROM staff_users WHERE id = '${s}'`);
    expect(
      await one(
        "SELECT updated_by_staff_id IS NULL FROM store_settings WHERE key = 'cart.max_lines'",
      ),
    ).toBe(true);
  });
});

describe('last active Owner guard', () => {
  const owner = async () => staff('Owner');
  const txn = (...stmts: string[]) => `BEGIN; ${stmts.join('; ')}; COMMIT`;
  const rollback = () => sqlRows(h, 'ROLLBACK').catch(() => undefined);

  it('rejects disabling, demoting or deleting the last active Owner; allows when another remains', async () => {
    // Start from a clean slate for this block: no active owner exists yet.
    const a = await owner();
    expect(await sqlState(h, `UPDATE staff_users SET status = 'disabled' WHERE id = '${a}'`)).toBe(
      CHECK,
    );
    expect(
      await sqlState(
        h,
        `UPDATE staff_users SET role_id = '${await roleId('Manager')}' WHERE id = '${a}'`,
      ),
    ).toBe(CHECK);
    expect(await sqlState(h, `DELETE FROM staff_users WHERE id = '${a}'`)).toBe(CHECK);
    expect(await one(`SELECT status FROM staff_users WHERE id = '${a}'`)).toBe('active');

    const b = await owner();
    expect(
      await sqlState(h, `UPDATE staff_users SET status = 'disabled' WHERE id = '${a}'`),
    ).toBeNull();
    expect(await sqlState(h, `DELETE FROM staff_users WHERE id = '${b}'`)).toBe(CHECK);
    // re-activate a, then b can leave
    expect(
      await sqlState(h, `UPDATE staff_users SET status = 'active' WHERE id = '${a}'`),
    ).toBeNull();
    expect(await sqlState(h, `DELETE FROM staff_users WHERE id = '${b}'`)).toBeNull();
  });

  it('is checked at commit: swapping Owners in one transaction is fine, leaving none is not', async () => {
    const [{ id: current } = { id: '' }] = (await sqlRows(
      h,
      "SELECT u.id::text AS id FROM staff_users u JOIN staff_roles r ON r.id = u.role_id WHERE r.is_owner AND u.status = 'active'",
    )) as { id: string }[];
    const next = await owner();
    expect(
      await sqlState(
        h,
        txn(
          `UPDATE staff_users SET status = 'disabled' WHERE id = '${current}'`,
          `UPDATE staff_users SET status = 'disabled' WHERE id = '${next}'`,
        ),
      ),
    ).toBe(CHECK);
    await rollback();
    const other = await staff('Manager', 'invited');
    expect(
      await sqlState(
        h,
        txn(
          `UPDATE staff_users SET status = 'disabled' WHERE id = '${current}'`,
          `UPDATE staff_users SET role_id = '${await roleId('Owner')}', status = 'active', password_hash = 'p' WHERE id = '${other}'`,
        ),
      ),
    ).toBeNull();
  });

  it('ignores changes to non-Owner staff and unrelated Owner columns', async () => {
    const s = await staff('Manager');
    expect(
      await sqlState(h, `UPDATE staff_users SET status = 'disabled' WHERE id = '${s}'`),
    ).toBeNull();
    expect(await sqlState(h, `DELETE FROM staff_users WHERE id = '${s}'`)).toBeNull();
    const ownerId = String(
      await one(
        "SELECT u.id::text FROM staff_users u JOIN staff_roles r ON r.id = u.role_id WHERE r.is_owner AND u.status = 'active' LIMIT 1",
      ),
    );
    expect(
      await sqlState(
        h,
        `UPDATE staff_users SET last_login_at = now(), full_name = 'New Name' WHERE id = '${ownerId}'`,
      ),
    ).toBeNull();
  });
});

describe('staff_recovery_codes', () => {
  it('stores 32-byte hashes, unique per user, cascades with the user', async () => {
    const s = await staff();
    const ins = (hs: string) =>
      `INSERT INTO staff_recovery_codes (staff_user_id, code_hash) VALUES ('${s}', ${hs})`;
    expect(await sqlState(h, ins(hash('21')))).toBeNull();
    expect(await sqlState(h, ins(hash('21')))).toBe(UNIQUE);
    expect(await sqlState(h, ins("decode('00','hex')"))).toBe(CHECK);
    await sqlRows(h, `DELETE FROM staff_users WHERE id = '${s}'`);
    expect(
      await one(`SELECT count(*)::int FROM staff_recovery_codes WHERE staff_user_id = '${s}'`),
    ).toBe(0);
  });
});

describe('auth_tokens (G-3)', () => {
  const ins = (cols: string, vals: string, hs = hash(uniq().slice(-2).padStart(2, '0'))) =>
    `INSERT INTO auth_tokens (${cols}, token_hash, expires_at) VALUES (${vals}, ${hs}, now() + interval '1 hour')`;

  it('exactly one subject; purposes are bound to the right realm', async () => {
    const c = await customer();
    const s = await staff('Support', 'invited');
    expect(
      await sqlState(h, ins('purpose, customer_id', `'email_verify', '${c}'`, hash('31'))),
    ).toBeNull();
    expect(await sqlState(h, ins('purpose', "'email_verify'", hash('32')))).toBe(CHECK); // no subject
    expect(
      await sqlState(
        h,
        ins('purpose, customer_id, staff_user_id', `'password_reset', '${c}', '${s}'`, hash('33')),
      ),
    ).toBe(CHECK); // two subjects
    expect(
      await sqlState(h, ins('purpose, staff_user_id', `'staff_invite', '${s}'`, hash('34'))),
    ).toBeNull();
    expect(
      await sqlState(h, ins('purpose, customer_id', `'staff_invite', '${c}'`, hash('35'))),
    ).toBe(CHECK);
    expect(
      await sqlState(h, ins('purpose, staff_user_id', `'email_verify', '${s}'`, hash('36'))),
    ).toBe(CHECK);
    expect(
      await sqlState(h, ins('purpose, customer_id', `'password_reset', '${c}'`, hash('37'))),
    ).toBeNull();
    expect(
      await sqlState(h, ins('purpose, staff_user_id', `'password_reset', '${s}'`, hash('38'))),
    ).toBeNull(); // staff reset
    expect(await sqlState(h, ins('purpose, customer_id', `'magic_link', '${c}'`, hash('39')))).toBe(
      CHECK,
    );
  });

  it('target_email is required exactly for email_change', async () => {
    const c = await customer();
    expect(
      await sqlState(
        h,
        ins('purpose, customer_id, target_email', `'email_change', '${c}', 'new@e.io'`, hash('41')),
      ),
    ).toBeNull();
    expect(
      await sqlState(h, ins('purpose, customer_id', `'email_change', '${c}'`, hash('42'))),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        ins('purpose, customer_id, target_email', `'email_verify', '${c}', 'new@e.io'`, hash('43')),
      ),
    ).toBe(CHECK);
  });

  it('token hash is 32 bytes and unique; expiry must follow creation; single-use consume is atomic', async () => {
    const c = await customer();
    expect(
      await sqlState(
        h,
        ins('purpose, customer_id', `'email_verify', '${c}'`, "decode('ab','hex')"),
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(h, ins('purpose, customer_id', `'email_verify', '${c}'`, hash('51'))),
    ).toBeNull();
    expect(
      await sqlState(h, ins('purpose, customer_id', `'email_verify', '${c}'`, hash('51'))),
    ).toBe(UNIQUE);
    expect(
      await sqlState(
        h,
        `INSERT INTO auth_tokens (purpose, customer_id, token_hash, expires_at) VALUES ('email_verify', '${c}', ${hash('52')}, now() - interval '1 day')`,
      ),
    ).toBe(CHECK);
    const consume = `UPDATE auth_tokens SET used_at = now() WHERE token_hash = ${hash('51')} AND used_at IS NULL AND expires_at > now() RETURNING id`;
    expect(await sqlRows(h, consume)).toHaveLength(1);
    expect(await sqlRows(h, consume)).toHaveLength(0);
  });

  it('tokens cascade with their subject', async () => {
    const c = await customer();
    await sqlRows(h, ins('purpose, customer_id', `'email_verify', '${c}'`, hash('61')));
    await sqlRows(h, `DELETE FROM customers WHERE id = '${c}'`);
    expect(
      await one(`SELECT count(*)::int FROM auth_tokens WHERE token_hash = ${hash('61')}`),
    ).toBe(0);
  });
});

describe('audit_log (append-only, schema.md section 3)', () => {
  const ins = (cols: string, vals: string) => `INSERT INTO audit_log (${cols}) VALUES (${vals})`;

  it('accepts staff, system and unknown-email auth rows; rejects anonymous non-auth actions', async () => {
    const actor = '0192e9a0-0000-7000-8000-000000000001';
    expect(
      await sqlState(
        h,
        ins('actor_type, actor_id, action', `'staff', '${actor}', 'product.update'`),
      ),
    ).toBeNull();
    expect(await sqlState(h, ins('actor_type, action', "'system', 'cleanup.run'"))).toBeNull();
    expect(
      await sqlState(h, ins('actor_type, action', "'provider', 'payment.webhook'")),
    ).toBeNull();
    expect(await sqlState(h, ins('actor_type, action', "'staff', 'auth.login_failed'"))).toBeNull();
    expect(await sqlState(h, ins('actor_type, action', "'customer', 'order.cancel'"))).toBe(CHECK);
    expect(await sqlState(h, ins('actor_type, action', "'robot', 'auth.login_failed'"))).toBe(
      CHECK,
    );
    expect(await sqlState(h, ins('actor_type, action', "'system', ''"))).toBe(CHECK);
  });

  it('stores ip as inet, jsonb snapshots, and caps before/after at 64 KiB', async () => {
    expect(
      await sqlState(
        h,
        ins(
          'actor_type, action, ip, before, after, metadata',
          `'system', 'x.y', '203.0.113.7', '{"a":1}', '{"a":2}', '{"uaHash":"00"}'`,
        ),
      ),
    ).toBeNull();
    expect(await sqlState(h, ins('actor_type, action, ip', "'system', 'x.y', 'not-an-ip'"))).toBe(
      '22P02',
    );
    const big = `'{"v":"${'x'.repeat(65536)}"}'`;
    expect(await sqlState(h, ins('actor_type, action, before', `'system', 'x.y', ${big}`))).toBe(
      CHECK,
    );
    expect(await sqlState(h, ins('actor_type, action, after', `'system', 'x.y', ${big}`))).toBe(
      CHECK,
    );
  });

  it('bounds metadata, request_id, permission and entity_type', async () => {
    const big = `'{"v":"${'x'.repeat(65536)}"}'`;
    expect(await sqlState(h, ins('actor_type, action, metadata', `'system', 'x.y', ${big}`))).toBe(
      CHECK,
    );
    expect(
      await sqlState(
        h,
        ins('actor_type, action, request_id', `'system', 'x.y', '${'r'.repeat(129)}'`),
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        ins('actor_type, action, permission', `'system', 'x.y', '${'p'.repeat(61)}'`),
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        ins('actor_type, action, entity_type', `'system', 'x.y', '${'e'.repeat(61)}'`),
      ),
    ).toBe(CHECK);
    expect(
      await sqlState(
        h,
        ins(
          'actor_type, action, request_id, permission, entity_type',
          `'system', 'x.y', '${'r'.repeat(128)}', '${'p'.repeat(60)}', '${'e'.repeat(60)}'`,
        ),
      ),
    ).toBeNull();
  });

  it('rejects UPDATE, DELETE and TRUNCATE for every role including the owner (55000)', async () => {
    await sqlRows(h, ins('actor_type, action', "'system', 'probe.row'"));
    expect(
      await sqlState(h, "UPDATE audit_log SET action = 'tamper' WHERE action = 'probe.row'"),
    ).toBe(GUARD);
    expect(await sqlState(h, "DELETE FROM audit_log WHERE action = 'probe.row'")).toBe(GUARD);
    expect(await sqlState(h, 'DELETE FROM audit_log')).toBe(GUARD);
    expect(await sqlState(h, 'TRUNCATE audit_log')).toBe(GUARD);
    expect(await one("SELECT count(*)::int FROM audit_log WHERE action = 'probe.row'")).toBe(1);
  });

  it('has both guard triggers under their documented names (retention path disables the first)', async () => {
    const rows = await sqlRows(
      h,
      "SELECT tgname::text AS n FROM pg_trigger WHERE tgrelid = 'audit_log'::regclass AND NOT tgisinternal ORDER BY 1",
    );
    expect(rows.map((r) => r.n)).toEqual([
      'audit_log_forbid_mutation',
      'audit_log_forbid_truncate',
    ]);
  });
});
