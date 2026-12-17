import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate';
import { createEmptyDb, createMigratedDb, sqlRows, testDatabaseUrl } from './helpers';

/**
 * M6 schema (MG-176, migrations 0017-0020). Runs on PGlite and, under `npm run test:pg`, on real
 * PostgreSQL. Rows cannot be deleted, so identifiers are per run.
 */
const url = testDatabaseUrl();
let h: DbHandle;
const run = Math.random().toString(36).slice(2, 8);
let paymentId = '';
let orderId = '';
let staffId = '';

async function idOf(q: string): Promise<string> {
  return String((await sqlRows(h, q))[0]?.id);
}

/** Constraint name (or SQLSTATE) of a failing statement; null when it succeeds. */
async function failureOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    const e = error as { constraint?: string; code?: string };
    return e.constraint ?? e.code ?? 'unknown';
  }
}

beforeAll(async () => {
  h = url ? await createDb(url, { poolMax: 4 }) : await createMigratedDb();
  const role = await idOf(
    `INSERT INTO staff_roles (name) VALUES ('pay-${run}') RETURNING id::text AS id`,
  );
  staffId = await idOf(
    `INSERT INTO staff_users (email, full_name, role_id, status) VALUES ('pay-${run}@example.invalid', 'S', '${role}', 'invited') RETURNING id::text AS id`,
  );
  // One transaction: the deferred totals trigger needs the line at commit.
  const conn = await h.runner();
  try {
    await conn.run('BEGIN');
    const [order] = await conn.run(
      `INSERT INTO orders (number, contact_email, contact_phone, contact_name, payment_status, payment_method,
         subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor, is_test, terms_accepted_at, locale)
       VALUES ('PAY-2026-${Date.now()}', 'c@example.invalid', '+0000000', 'C', 'initiated', 'online',
         1000, 0, 0, 0, 1000, true, now(), 'az') RETURNING id::text AS id`,
    );
    orderId = String(order?.id);
    await conn.run(
      `INSERT INTO order_lines (order_id, type, name_snapshot, sku_snapshot, unit_price_minor, quantity, position)
       VALUES ('${orderId}', 'variant', 'n', 's', 1000, 1, 0)`,
    );
    await conn.run('COMMIT');
  } finally {
    await conn.release();
  }
  paymentId = await idOf(
    `INSERT INTO payments (order_id, provider, method, amount_minor, is_test) VALUES ('${orderId}', 'sandbox', 'online', 1000, true) RETURNING id::text AS id`,
  );
});
afterAll(async () => {
  await h.close();
});

function insertSql(table: string, row: Record<string, string>): string {
  return `INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.values(row).join(',')})`;
}

const event = (eventId: string, extra: Record<string, string> = {}) =>
  insertSql('payment_events', {
    provider: `'sandbox'`,
    provider_event_id: `'${eventId}'`,
    type: `'paid'`,
    payload_redacted: `'{}'`,
    ...extra,
  });

const refund = (extra: Record<string, string> = {}) =>
  insertSql('refunds', {
    payment_id: `'${paymentId}'`,
    order_id: `'${orderId}'`,
    amount_minor: '100',
    reason: `'r'`,
    mode: `'manual'`,
    staff_user_id: `'${staffId}'`,
    idempotency_key: 'uuidv7()',
    ...extra,
  });

describe('payment_events', () => {
  it('stores one row per (provider, provider_event_id), unknown payments included', async () => {
    const dedupe = `${event(`d-${run}`)} ON CONFLICT (provider, provider_event_id) DO NOTHING RETURNING id`;
    expect(await sqlRows(h, dedupe)).toHaveLength(1);
    expect(await sqlRows(h, dedupe)).toHaveLength(0);
    expect(await failureOf(event(`d-${run}`))).toBe('payment_events_provider_event_uq');
    expect(await failureOf(event(`d-${run}`, { provider: `'other'` }))).toBeNull();
  });

  it('enforces its checks', async () => {
    const id = `c-${run}`;
    expect(await failureOf(event(''))).toBe('payment_events_provider_event_id_ck');
    expect(await failureOf(event('x'.repeat(201)))).toBe('payment_events_provider_event_id_ck');
    expect(await failureOf(event(id, { type: `'nope'` }))).toBe('payment_events_type_ck');
    expect(await failureOf(event(id, { outcome: `'applied'` }))).toBe(
      'payment_events_processed_ck',
    );
    expect(await failureOf(event(id, { outcome: `'nope'`, processed_at: 'now()' }))).toBe(
      'payment_events_outcome_ck',
    );
    expect(await failureOf(event(id, { attempts: '-1' }))).toBe('payment_events_attempts_ck');
    expect(await failureOf(event(id, { payload_redacted: `to_jsonb(repeat('x', 65536))` }))).toBe(
      'payment_events_payload_ck',
    );
  });

  it('allows updating only the processing columns and never deleting or truncating', async () => {
    const id = `m-${run}`;
    await sqlRows(h, event(id, { payment_id: `'${paymentId}'` }));
    const where = `WHERE provider = 'sandbox' AND provider_event_id = '${id}'`;
    expect(
      await failureOf(
        `UPDATE payment_events SET processed_at = now(), outcome = 'applied', attempts = 1, last_error = 'e' ${where}`,
      ),
    ).toBeNull();
    for (const change of [
      'id = uuidv7()',
      'payment_id = NULL',
      `provider = 'x'`,
      `provider_event_id = 'x'`,
      `type = 'failed'`,
      'amount_minor = 1',
      `currency = 'AZN'`,
      'occurred_at = now()',
      `payload_redacted = '{"a":1}'`,
      `received_at = now() + interval '1 day'`,
    ]) {
      expect(await failureOf(`UPDATE payment_events SET ${change} ${where}`), change).toBe('55000');
    }
    expect(await failureOf(`DELETE FROM payment_events ${where}`)).toBe('55000');
    expect(await failureOf('TRUNCATE payment_events')).toBe('55000');
  });
});

describe('refunds', () => {
  it('defaults to pending and enforces checks, references and idempotency', async () => {
    const [first] = await sqlRows(h, `${refund()} RETURNING status, idempotency_key::text AS key`);
    expect(first?.status).toBe('pending');
    expect(await failureOf(refund({ idempotency_key: `'${String(first?.key)}'` }))).toBe(
      'refunds_idempotency_key_uq',
    );
    expect(await failureOf(refund({ amount_minor: '0' }))).toBe('refunds_amount_ck');
    expect(await failureOf(refund({ reason: `repeat('x', 301)` }))).toBe('refunds_reason_ck');
    expect(await failureOf(refund({ mode: `'cash'` }))).toBe('refunds_mode_ck');
    expect(await failureOf(refund({ status: `'done'` }))).toBe('refunds_status_ck');
    expect(await failureOf(refund({ payment_id: 'uuidv7()' }))).toBe('refunds_payment_id_fk');
    expect(await failureOf(refund({ order_id: 'uuidv7()' }))).toBe('refunds_order_id_fk');
    expect(await failureOf(refund({ staff_user_id: 'uuidv7()' }))).toBe('refunds_staff_user_id_fk');
    expect(await failureOf(refund({ staff_user_id: 'NULL' }))).toBe('23502');
  });
});

describe('payments refund capacity', () => {
  it('lets a partially refunded payment reserve the whole remainder, never more', async () => {
    const where = `WHERE id = '${paymentId}'`;
    await sqlRows(
      h,
      `UPDATE payments SET status = 'paid', paid_at = now(), verified_amount_minor = 1000 ${where}`,
    );
    const partial = (minor: number) =>
      `UPDATE payments SET status = 'partially_refunded', refunded_minor = ${minor} ${where}`;
    expect(await failureOf(partial(0))).toBe('payments_partially_refunded_ck');
    expect(await failureOf(partial(400))).toBeNull();
    expect(await failureOf(partial(1000))).toBeNull();
    expect(await failureOf(partial(1001))).toBe('payments_refunded_le_amount_ck');
  });
});

describe('status_transitions', () => {
  it('holds the payment and reinstatement moves of domain-model.md section 4', async () => {
    const rows = await sqlRows(h, 'SELECT machine, from_status, to_status FROM status_transitions');
    const seeded = new Set(
      rows.map((r) => `${String(r.machine)}:${String(r.from_status)}>${String(r.to_status)}`),
    );
    const moves: [string, string[], string[]][] = [
      ['payment', ['initiated'], ['pending', 'paid', 'failed', 'cancelled', 'expired']],
      ['payment', ['pending'], ['paid', 'failed', 'cancelled', 'expired']],
      ['payment', ['initiated', 'pending'], ['failed_verification']],
      ['payment', ['paid'], ['partially_refunded']],
      ['payment', ['partially_refunded'], ['refunded']],
      ['payment', ['failed_verification'], ['paid', 'failed']],
      ['payment', ['expired', 'cancelled', 'failed'], ['paid', 'failed_verification']],
      ['order', ['expired', 'cancelled'], ['confirmed']],
    ];
    const missing = moves.flatMap(([m, from, to]) =>
      from.flatMap((f) => to.map((t) => `${m}:${f}>${t}`)).filter((k) => !seeded.has(k)),
    );
    expect(missing).toEqual([]);
  });
});

/** Roles as on a real deployment: proves the migration's own REVOKE/GRANT, before grants.sql runs. */
describe.skipIf(url)('upgrade from 0016 with the runtime role present', () => {
  it('applies 0017-0026 once, keeps rows and limits mg_app on payment_events', async () => {
    const dir = `${mkdtempSync(join(tmpdir(), 'mg-upgrade-'))}/`;
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const journalPath = `${dir}meta/_journal.json`;
    const full = readFileSync(journalPath, 'utf8');
    const journal = JSON.parse(full) as { entries: { idx: number }[] };
    writeFileSync(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 16) }),
    );
    const db = await createEmptyDb();
    try {
      await sqlRows(db, 'CREATE ROLE mg_app');
      await sqlRows(
        db,
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mg_app',
      );
      await runMigrations(db, { dir });
      await sqlRows(db, `INSERT INTO staff_roles (name) VALUES ('kept')`);
      writeFileSync(journalPath, full);
      const upgraded = await runMigrations(db, { dir });
      expect(upgraded.applied.map((t) => t.slice(0, 4))).toEqual([
        '0017',
        '0018',
        '0019',
        '0020',
        '0021',
        '0022',
        '0023',
        '0024',
        '0025',
        '0026',
      ]);
      expect((await runMigrations(db, { dir })).applied).toEqual([]);
      const [priv] = await sqlRows(
        db,
        `SELECT has_table_privilege('mg_app', 'payment_events', 'INSERT') AS i,
           has_table_privilege('mg_app', 'payment_events', 'UPDATE') AS u,
           has_table_privilege('mg_app', 'payment_events', 'DELETE') AS d,
           has_column_privilege('mg_app', 'payment_events', 'outcome', 'UPDATE') AS co,
           has_column_privilege('mg_app', 'payment_events', 'payload_redacted', 'UPDATE') AS cp,
           has_function_privilege('mg_app', 'payment_events_guard_update()', 'EXECUTE') AS f,
           (SELECT count(*)::int FROM staff_roles WHERE name = 'kept') AS kept`,
      );
      expect(priv).toEqual({ i: true, u: false, d: false, co: true, cp: false, f: false, kept: 1 });
    } finally {
      await db.close();
    }
  });
});
