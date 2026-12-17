import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows } from './helpers';

/** email_outbox (MG-202, migration 0023). Synthetic data only; names are per run for real PostgreSQL. */
const run = Math.random().toString(36).slice(2, 8);
let h: DbHandle;
let orderId = '';
let seq = 0;

beforeAll(async () => {
  h = await createMigratedDb();
  orderId = String((await sqlRows(h, 'SELECT uuidv7()::text AS id'))[0]?.id);
  const product = String(
    (
      await sqlRows(h, `INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`)
    )[0]?.id,
  );
  const variant = String(
    (
      await sqlRows(
        h,
        `INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES ('${product}', 'standard', 'EO-${run}', 500) RETURNING id::text AS id`,
      )
    )[0]?.id,
  );
  const conn = await h.runner();
  try {
    await conn.run('BEGIN');
    await conn.run(
      `INSERT INTO orders (id, number, contact_email, contact_phone, contact_name, payment_status, payment_method,
         subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor, is_test, terms_accepted_at, locale,
         requires_age_check)
       VALUES ('${orderId}', 'MG-2026-${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}',
         'a@example.invalid', '+994000000000', 'A', 'initiated', 'online', 1000, 0, 200, 0, 1200, true, now(), 'az', false)`,
    );
    await conn.run(
      `INSERT INTO order_lines (order_id, type, variant_id, name_snapshot, sku_snapshot, unit_price_minor, quantity, age_restricted)
       VALUES ('${orderId}', 'variant', '${variant}', 'n', 's', 500, 2, false)`,
    );
    await conn.run('COMMIT');
  } finally {
    await conn.release();
  }
});
afterAll(async () => {
  await h.close();
});

async function failure(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    const e = error as { constraint?: string; code?: string; message?: string };
    return e.constraint ?? e.code ?? e.message ?? 'unknown';
  }
}

function insert(o: Record<string, string> = {}): string {
  const v = {
    template: "'order_shipped'",
    to_email: "'a@example.invalid'",
    locale: "'az'",
    dedupe_key: `'order_shipped:${run}-${++seq}'`,
    status: "'pending'",
    ...o,
  };
  return `INSERT INTO email_outbox (template, order_id, to_email, locale, dedupe_key, status)
    VALUES (${v.template}, '${orderId}', ${v.to_email}, ${v.locale}, ${v.dedupe_key}, ${v.status})`;
}

describe('email_outbox', () => {
  it('accepts a valid row with defaults', async () => {
    const key = `'order_received:${run}-ok'`;
    expect(await failure(insert({ template: "'order_received'", dedupe_key: key }))).toBeNull();
    const [row] = await sqlRows(
      h,
      `SELECT attempts, status, sent_at, id::text AS id FROM email_outbox WHERE dedupe_key = ${key}`,
    );
    expect(row).toMatchObject({ attempts: 0, status: 'pending', sent_at: null });
  });

  it('rejects a duplicate dedupe_key', async () => {
    const key = `'order_shipped:${run}-dup'`;
    expect(await failure(insert({ dedupe_key: key }))).toBeNull();
    expect(await failure(insert({ dedupe_key: key }))).toBe('email_outbox_dedupe_key_uq');
  });

  it('rejects unknown template, status, unknown locale and bad lengths', async () => {
    expect(await failure(insert({ template: "'newsletter'" }))).toBe('email_outbox_template_ck');
    expect(await failure(insert({ status: "'queued'" }))).toBe('email_outbox_status_ck');
    expect(await failure(insert({ locale: "'zz'" }))).toBe('email_outbox_locale_locales_code_fk');
    expect(await failure(insert({ to_email: `'${'a'.repeat(250)}@x.io'` }))).toBe(
      'email_outbox_to_email_ck',
    );
    await sqlRows(h, insert({ dedupe_key: `'order_shipped:${run}-err'` }));
    expect(
      await failure(
        `UPDATE email_outbox SET last_error_code = '${'e'.repeat(61)}' WHERE dedupe_key = 'order_shipped:${run}-err'`,
      ),
    ).toBe('email_outbox_last_error_code_ck');
  });

  it('rejects a missing order and blocks deleting an order that has outbox rows', async () => {
    expect(
      await failure(insert({}).replace(`'${orderId}'`, `'00000000-0000-7000-8000-000000000000'`)),
    ).toBe('email_outbox_order_id_orders_id_fk');
    expect(await failure(`DELETE FROM orders WHERE id = '${orderId}'`)).not.toBeNull();
  });

  it('lets erasure clear to_email on a sent row but not on a pending one', async () => {
    const key = `'order_delivered:${run}-erase'`;
    await sqlRows(h, insert({ template: "'order_delivered'", dedupe_key: key }));
    expect(await failure(`UPDATE email_outbox SET to_email = NULL WHERE dedupe_key = ${key}`)).toBe(
      'email_outbox_pending_to_email_ck',
    );
    expect(
      await failure(
        `UPDATE email_outbox SET status = 'sent', sent_at = now(), to_email = NULL WHERE dedupe_key = ${key}`,
      ),
    ).toBeNull();
  });

  it('has the partial pending index', async () => {
    const [idx] = await sqlRows(
      h,
      `SELECT indexdef FROM pg_indexes WHERE indexname = 'email_outbox_pending_idx'`,
    );
    expect(String(idx?.indexdef)).toContain("status = 'pending'");
  });
});
