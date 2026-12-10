import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate';
import { createEmptyDb, createMigratedDb, sqlRows, sqlState } from './helpers';

/** Migration 0004 (MG-063): consent_record, customers.terms_version, operator_password_reset token purpose. */
const CHECK = '23514';
const FK = '23503';
const GUARD = '55000';

let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

let n = 0;
const uniq = () => String(++n).padStart(6, '0');
const one = async (q: string) => Object.values((await sqlRows(h, q))[0] ?? {})[0];

async function customer(extraCols = '', extraVals = ''): Promise<string> {
  const rows = await sqlRows(
    h,
    `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at${extraCols})
     VALUES ('k${uniq()}@example.invalid', 'phc', 'Test Customer', now()${extraVals}) RETURNING id::text AS id`,
  );
  return String(rows[0]?.id);
}
const VISITOR = '0197a000-0000-7000-8000-000000000001';
const consent = (cols: string, vals: string) =>
  `INSERT INTO consent_record (${cols}, notice_version, source) VALUES (${vals}, 'v1', 'banner')`;
async function row(purpose = 'analytics'): Promise<string> {
  const c = await customer();
  const r = await sqlRows(
    h,
    `${consent('customer_id, purpose, granted', `'${c}', '${purpose}', true`)} RETURNING id::text AS id`,
  );
  return String(r[0]?.id);
}

describe('consent_record constraints', () => {
  it('accepts customer-only and visitor-only analytics rows and applies defaults', async () => {
    const c = await customer();
    expect(
      await sqlState(
        h,
        consent('customer_id, purpose, granted', `'${c}', 'marketing_email', true`),
      ),
    ).toBeNull();
    expect(
      await sqlState(
        h,
        consent('visitor_id, purpose, granted', `'${VISITOR}', 'analytics', false`),
      ),
    ).toBeNull();
    const [r] = await sqlRows(
      h,
      `SELECT recorded_at IS NOT NULL AS ts, id IS NOT NULL AS id, request_id FROM consent_record WHERE visitor_id = '${VISITOR}'`,
    );
    expect(r).toEqual({ ts: true, id: true, request_id: null });
  });

  it('requires a subject (customer_id or visitor_id)', async () => {
    expect(await sqlState(h, consent('purpose, granted', `'analytics', true`))).toBe(CHECK);
  });

  it('rejects a visitor-only marketing_email row', async () => {
    expect(
      await sqlState(
        h,
        consent('visitor_id, purpose, granted', `'${VISITOR}', 'marketing_email', true`),
      ),
    ).toBe(CHECK);
  });

  it('rejects unknown purpose, source and bad notice_version lengths', async () => {
    expect(
      await sqlState(h, consent('visitor_id, purpose, granted', `'${VISITOR}', 'ads', true`)),
    ).toBe(CHECK);
    const ins = (src: string, ver: string) =>
      `INSERT INTO consent_record (visitor_id, purpose, granted, notice_version, source)
       VALUES ('${VISITOR}', 'analytics', true, '${ver}', '${src}')`;
    expect(await sqlState(h, ins('email', 'v1'))).toBe(CHECK);
    expect(await sqlState(h, ins('banner', ''))).toBe(CHECK);
    expect(await sqlState(h, ins('banner', 'x'.repeat(41)))).toBe(CHECK);
    expect(await sqlState(h, ins('banner', 'x'.repeat(40)))).toBeNull();
    expect(await sqlState(h, ins('admin_on_request', 'v2'))).toBeNull();
    expect(await sqlState(h, ins('registration', 'v1'))).toBeNull();
    expect(await sqlState(h, ins('Registration', 'v1'))).toBe(CHECK);
  });

  it('customer_id references customers; a referenced customer cannot be deleted (RESTRICT)', async () => {
    expect(
      await sqlState(
        h,
        consent('customer_id, purpose, granted', `'${VISITOR}', 'analytics', true`),
      ),
    ).toBe(FK);
    const c = await customer();
    await sqlRows(h, consent('customer_id, purpose, granted', `'${c}', 'analytics', true`));
    expect(await sqlState(h, `DELETE FROM customers WHERE id = '${c}'`)).toBe('23001');
  });

  it('indexes serve current-state lookups and are partial', async () => {
    const rows = await sqlRows(
      h,
      `SELECT indexname::text AS n, indexdef FROM pg_indexes WHERE tablename = 'consent_record' ORDER BY 1`,
    );
    const defs = Object.fromEntries(rows.map((r) => [String(r.n), String(r.indexdef)]));
    expect(defs.consent_record_customer_idx).toMatch(
      /\(customer_id, purpose, recorded_at DESC, id DESC\) WHERE \(customer_id IS NOT NULL\)/,
    );
    expect(defs.consent_record_visitor_idx).toMatch(
      /\(visitor_id, purpose, recorded_at DESC, id DESC\) WHERE \(visitor_id IS NOT NULL\)/,
    );
  });
});

describe('consent_record append-only guard (schema.md section 19)', () => {
  it('UPDATE always raises 55000, also as the table owner', async () => {
    const id = await row();
    expect(await sqlState(h, `UPDATE consent_record SET granted = false WHERE id = '${id}'`)).toBe(
      GUARD,
    );
    // Even with the purge flag set the UPDATE stays forbidden.
    await sqlRows(h, "SELECT set_config('mg.purge_ctx', 'consent_retention', false)");
    try {
      expect(
        await sqlState(h, `UPDATE consent_record SET granted = false WHERE id = '${id}'`),
      ).toBe(GUARD);
    } finally {
      await sqlRows(h, "SELECT set_config('mg.purge_ctx', '', false)");
    }
    expect(await one(`SELECT granted FROM consent_record WHERE id = '${id}'`)).toBe(true);
  });

  it('DELETE as owner is rejected when the setting is unset (NULL case) or wrong', async () => {
    const id = await row();
    // Unset: current_setting(..., true) yields NULL (never set in this session) or '' after reset.
    expect(await sqlState(h, `DELETE FROM consent_record WHERE id = '${id}'`)).toBe(GUARD);
    await sqlRows(h, "SELECT set_config('mg.purge_ctx', 'something_else', false)");
    try {
      expect(await sqlState(h, `DELETE FROM consent_record WHERE id = '${id}'`)).toBe(GUARD);
    } finally {
      await sqlRows(h, "SELECT set_config('mg.purge_ctx', '', false)");
    }
    expect(await sqlRows(h, `SELECT 1 FROM consent_record WHERE id = '${id}'`)).toHaveLength(1);
  });

  it('DELETE succeeds only for the owner with mg.purge_ctx = consent_retention (transaction-local)', async () => {
    const id = await row();
    const conn = await h.runner();
    try {
      await conn.run('BEGIN');
      await conn.run("SELECT set_config('mg.purge_ctx', 'consent_retention', true)");
      await conn.run(`DELETE FROM consent_record WHERE id = '${id}'`);
      await conn.run('COMMIT');
    } finally {
      await conn.release();
    }
    expect(await sqlRows(h, `SELECT 1 FROM consent_record WHERE id = '${id}'`)).toHaveLength(0);
    // The transaction-local flag is gone after COMMIT: the next DELETE is rejected again.
    const id2 = await row();
    expect(await sqlState(h, `DELETE FROM consent_record WHERE id = '${id2}'`)).toBe(GUARD);
  });

  it('recorded_at and id are server-set: caller-supplied values are ignored', async () => {
    const c = await customer();
    const fakeId = '00000000-0000-7000-8000-00000000abcd';
    const [r] = await sqlRows(
      h,
      `INSERT INTO consent_record (id, customer_id, purpose, granted, notice_version, source, recorded_at)
       VALUES ('${fakeId}', '${c}', 'analytics', true, 'v1', 'banner', '2000-01-01T00:00:00Z')
       RETURNING id::text AS id, (recorded_at > now() - interval '1 minute') AS fresh`,
    );
    expect(r?.fresh).toBe(true);
    expect(r?.id).not.toBe(fakeId);
    expect(await sqlRows(h, `SELECT 1 FROM consent_record WHERE id = '${fakeId}'`)).toHaveLength(0);
  });

  it('TRUNCATE is rejected for the owner (forbid_truncate)', async () => {
    await row();
    expect(await sqlState(h, 'TRUNCATE consent_record')).toBe(GUARD);
  });

  it('the guard is SECURITY INVOKER with a pinned search_path and not executable by PUBLIC', async () => {
    const [f] = await sqlRows(
      h,
      `SELECT prosecdef, proconfig::text AS cfg FROM pg_proc WHERE proname = 'consent_record_guard'`,
    );
    expect(f?.prosecdef).toBe(false);
    expect(String(f?.cfg)).toContain('search_path=pg_catalog, pg_temp');
    expect(
      await one(`SELECT has_function_privilege('public', 'consent_record_guard()', 'EXECUTE')`),
    ).toBe(false);
    const trg = await sqlRows(
      h,
      `SELECT tgname::text AS n FROM pg_trigger WHERE tgrelid = 'consent_record'::regclass AND NOT tgisinternal ORDER BY 1`,
    );
    expect(trg.map((t) => t.n)).toEqual([
      'consent_record_forbid_truncate',
      'consent_record_guard',
      'consent_record_set_server_fields',
    ]);
  });
});

describe('customers.terms_version', () => {
  it('is nullable and accepts 1..40 characters', async () => {
    expect(await sqlState(h, `SELECT 1`)).toBeNull();
    const c = await customer();
    expect(await one(`SELECT terms_version FROM customers WHERE id = '${c}'`)).toBeNull();
    expect(
      await sqlState(h, `UPDATE customers SET terms_version = 'terms-2026-12' WHERE id = '${c}'`),
    ).toBeNull();
    expect(
      await sqlState(
        h,
        `UPDATE customers SET terms_version = '${'v'.repeat(40)}' WHERE id = '${c}'`,
      ),
    ).toBeNull();
  });

  it('rejects empty and over-long values', async () => {
    const c = await customer();
    expect(await sqlState(h, `UPDATE customers SET terms_version = '' WHERE id = '${c}'`)).toBe(
      CHECK,
    );
    expect(
      await sqlState(
        h,
        `UPDATE customers SET terms_version = '${'v'.repeat(41)}' WHERE id = '${c}'`,
      ),
    ).toBe(CHECK);
  });
});

describe('auth_tokens purpose operator_password_reset', () => {
  const hash = (b: string) => `decode('${b.repeat(32)}', 'hex')`;
  const staffId = async () => {
    const rid = await one(`SELECT id::text FROM staff_roles WHERE name = 'Support'`);
    const r = await sqlRows(
      h,
      `INSERT INTO staff_users (email, password_hash, full_name, role_id, status)
       VALUES ('o${uniq()}@example.invalid', 'phc', 'Test Staff', '${String(rid)}', 'active') RETURNING id::text AS id`,
    );
    return String(r[0]?.id);
  };
  const tok = (purpose: string, col: string, id: string, b: string) =>
    `INSERT INTO auth_tokens (purpose, token_hash, ${col}, expires_at)
     VALUES ('${purpose}', ${hash(b)}, '${id}', now() + interval '1 hour')`;

  it('accepts operator_password_reset for a staff user only', async () => {
    const s = await staffId();
    const c = await customer();
    expect(await sqlState(h, tok('operator_password_reset', 'staff_user_id', s, 'a1'))).toBeNull();
    expect(await sqlState(h, tok('operator_password_reset', 'customer_id', c, 'a2'))).toBe(CHECK);
  });

  it('keeps the previous purposes and still rejects unknown ones', async () => {
    const s = await staffId();
    const c = await customer();
    expect(await sqlState(h, tok('password_reset', 'staff_user_id', s, 'b1'))).toBeNull();
    expect(await sqlState(h, tok('password_reset', 'customer_id', c, 'b2'))).toBeNull();
    expect(await sqlState(h, tok('email_verify', 'customer_id', c, 'b3'))).toBeNull();
    expect(await sqlState(h, tok('staff_invite', 'staff_user_id', s, 'b4'))).toBeNull();
    expect(await sqlState(h, tok('staff_invite', 'customer_id', c, 'b5'))).toBe(CHECK);
    expect(await sqlState(h, tok('operator_reset', 'staff_user_id', s, 'b6'))).toBe(CHECK);
  });

  it('the swapped CHECK constraints are validated', async () => {
    const rows = await sqlRows(
      h,
      `SELECT conname::text AS n, convalidated AS v FROM pg_constraint
       WHERE conname IN ('auth_tokens_purpose_ck','auth_tokens_staff_invite_ck','customers_terms_version_ck')`,
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.v, String(r.n)).toBe(true);
  });
});

describe('migration 0004 apply path', () => {
  it('applies on top of a populated 0003 database and keeps existing rows valid', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mg-0003-'));
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { tag: string }[] };
    const idx = journal.entries.findIndex((e) => e.tag.startsWith('0004_'));
    expect(idx).toBeGreaterThan(0);
    writeFileSync(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, idx) }),
    );
    const db = await createEmptyDb();
    try {
      await runMigrations(db, { dir: `${dir}/` });
      await sqlRows(
        db,
        `INSERT INTO customers (id, email, password_hash, full_name, terms_accepted_at)
         VALUES ('0197a000-0000-7000-8000-0000000000c1', 'old@example.invalid', 'phc', 'Old Customer', now())`,
      );
      await sqlRows(
        db,
        `INSERT INTO auth_tokens (purpose, token_hash, customer_id, expires_at)
         VALUES ('password_reset', decode('${'cd'.repeat(32)}', 'hex'), '0197a000-0000-7000-8000-0000000000c1', now() + interval '1 hour')`,
      );
      const res = await runMigrations(db); // real journal: 0004 (and later) pending
      expect(res.applied[0]).toMatch(/^0004_/);
      const [c] = await sqlRows(db, 'SELECT terms_version FROM customers');
      expect(c?.terms_version).toBeNull();
      const [t] = await sqlRows(db, 'SELECT count(*)::int AS n FROM auth_tokens');
      expect(t?.n).toBe(1);
      const [k] = await sqlRows(db, 'SELECT count(*)::int AS n FROM consent_record');
      expect(k?.n).toBe(0);
    } finally {
      await db.close();
    }
  });
});
