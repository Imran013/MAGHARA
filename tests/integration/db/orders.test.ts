import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { MIGRATIONS_DIR, runMigrations } from '@/db/migrate';
import { runSeeds } from '@/db/seed';
import { createEmptyDb, createMigratedDb, sqlRows, testDatabaseUrl } from './helpers';

/**
 * M5 schema (MG-169, migrations 0014-0016). Runs on PGlite, and on real PostgreSQL under
 * `npm run test:pg`; the concurrency cases need more than one connection and run only there.
 * Rows are never cleaned up on real PostgreSQL (orders are undeletable), so names are per run.
 */
const url = testDatabaseUrl();
let h: DbHandle;
const run = Math.random().toString(36).slice(2, 8);
let seq = 0;
const next = () => ++seq;
const hex = (n: number) => `decode('${'ab'.repeat(n)}', 'hex')`;
const uniqueHash = () => `sha256(convert_to('${run}-${next()}', 'UTF8'))`;

let variantId = '';
let itemId = '';
let packagingId = '';
let staffId = '';

beforeAll(async () => {
  h = url ? await createDb(url, { poolMax: 12 }) : await createMigratedDb();
  variantId = await variant();
  itemId = await idOf(
    `INSERT INTO inventory_items (variant_id, on_hand) VALUES ('${variantId}', 5) RETURNING id::text AS id`,
  );
  packagingId = await idOf(
    `INSERT INTO packaging_options (sku, capacity_slots, price_minor) VALUES ('P-${run}', 3, 100) RETURNING id::text AS id`,
  );
  const role = await idOf(
    `INSERT INTO staff_roles (name) VALUES ('r-${run}') RETURNING id::text AS id`,
  );
  staffId = await idOf(
    `INSERT INTO staff_users (email, full_name, role_id, status) VALUES ('s-${run}@example.invalid', 'S', '${role}', 'invited') RETURNING id::text AS id`,
  );
});
afterAll(async () => {
  await h.close();
});

async function idOf(q: string): Promise<string> {
  return String((await sqlRows(h, q))[0]?.id);
}

/** Constraint name (or SQLSTATE) of a failing statement; null when it succeeds. */
function failure(error: unknown): string {
  const e = error as { constraint?: string; code?: string; message?: string };
  return e.constraint ?? e.code ?? e.message ?? 'unknown';
}

async function constraintOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    return failure(error);
  }
}

/** Runs statements in one transaction, so deferred constraint triggers fire at COMMIT. */
async function txn(...statements: string[]): Promise<string | null> {
  const conn = await h.runner();
  try {
    await conn.run('BEGIN');
    try {
      for (const s of statements) await conn.run(s);
      await conn.run('COMMIT');
      return null;
    } catch (error) {
      await conn.run('ROLLBACK').catch(() => undefined);
      return failure(error);
    }
  } finally {
    await conn.release();
  }
}

async function variant(): Promise<string> {
  const product = await idOf(
    `INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
  );
  return idOf(
    `INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES ('${product}', 'standard', 'V-${run}-${next()}', 500) RETURNING id::text AS id`,
  );
}

const newId = async () => idOf('SELECT uuidv7()::text AS id');

interface OrderOptions {
  total?: number;
  subtotal?: number;
  requiresAge?: boolean;
  lineAge?: boolean;
  lines?: boolean;
  customerId?: string;
  cartId?: string;
}

function orderSql(id: string, o: OrderOptions = {}): string[] {
  const subtotal = o.subtotal ?? 1000;
  const age = o.requiresAge ?? false;
  const number = `MG-2026-${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}`;
  const statements = [
    `INSERT INTO orders (id, number, customer_id, cart_id, contact_email, contact_phone, contact_name, payment_status,
       payment_method, subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor, is_test,
       terms_accepted_at, locale, requires_age_check, age_attested_at, age_attestation_version)
     VALUES ('${id}', '${number}', ${o.customerId ? `'${o.customerId}'` : 'NULL'}, ${o.cartId ? `'${o.cartId}'` : 'NULL'},
       'a@example.invalid', '+994000000000', 'A', 'initiated', 'online', ${subtotal}, 0, 200, 0,
       ${o.total ?? subtotal + 200}, true, now(), 'az', ${age}, ${age ? 'now()' : 'NULL'}, ${age ? "'v1'" : 'NULL'})`,
  ];
  if (o.lines !== false) {
    statements.push(
      `INSERT INTO order_lines (order_id, type, variant_id, name_snapshot, sku_snapshot, unit_price_minor, quantity, age_restricted)
       VALUES ('${id}', 'variant', '${variantId}', 'n', 's', 500, 2, ${o.lineAge ?? age})`,
    );
  }
  return statements;
}

async function order(o: OrderOptions = {}): Promise<string> {
  const id = await newId();
  expect(await txn(...orderSql(id, o))).toBeNull();
  return id;
}

const cart = () =>
  idOf(
    `INSERT INTO carts (guest_token_hash, expires_at) VALUES (${uniqueHash()}, now() + interval '30 days') RETURNING id::text AS id`,
  );

const line = (cartId: string, v: string, quantity = 1, message = 'NULL') =>
  `INSERT INTO cart_lines (cart_id, type, variant_id, quantity, gift_message)
   VALUES ('${cartId}', 'variant', '${v}', ${quantity}, ${message})`;

async function fillCart(cartId: string, count: number): Promise<string[]> {
  const variants: string[] = [];
  for (let i = 0; i < count; i++) {
    const v = await variant();
    variants.push(v);
    await sqlRows(h, line(cartId, v));
  }
  return variants;
}

/** domain-model.md section 4, transcribed. MG-171 compares the TS state machine with the table. */
function domainTransitions(): string[] {
  const out: string[] = [];
  const add = (machine: string, from: string, ...to: string[]) =>
    to.forEach((t) => out.push(`${machine}:${from}>${t}`));
  add('order', 'pending_payment', 'confirmed', 'expired', 'cancelled');
  add('order', 'confirmed', 'processing', 'cancelled');
  add('order', 'processing', 'completed', 'cancelled');
  add('order', 'expired', 'confirmed');
  add('order', 'cancelled', 'confirmed');
  add('payment', 'initiated', 'pending', 'paid', 'failed', 'cancelled', 'expired');
  add('payment', 'pending', 'paid', 'failed', 'cancelled', 'expired');
  // paid -> refunded (full refund in one step) is from schema.md section 12.
  add('payment', 'paid', 'partially_refunded', 'refunded');
  add('payment', 'partially_refunded', 'refunded');
  // "any non-terminal -> failed_verification": the two open states.
  add('payment', 'initiated', 'failed_verification');
  add('payment', 'pending', 'failed_verification');
  add('payment', 'failed_verification', 'paid', 'failed');
  for (const late of ['expired', 'cancelled', 'failed'])
    add('payment', late, 'paid', 'failed_verification');
  add('delivery', 'not_started', 'preparing');
  add('delivery', 'preparing', 'out_for_delivery', 'ready_for_pickup');
  add('delivery', 'out_for_delivery', 'delivered', 'failed_attempt');
  add('delivery', 'failed_attempt', 'out_for_delivery', 'returned');
  add('delivery', 'ready_for_pickup', 'delivered');
  return out.sort();
}

describe('status transitions', () => {
  it('the seeded table equals domain-model.md section 4', async () => {
    const rows = await sqlRows(h, 'SELECT machine, from_status, to_status FROM status_transitions');
    expect(rows.map((r) => `${r.machine}:${r.from_status}>${r.to_status}`).sort()).toEqual(
      domainTransitions(),
    );
  });

  it('rejects forbidden order moves and allows seeded ones', async () => {
    const id = await order();
    const to = (s: string) => `UPDATE orders SET status = '${s}' WHERE id = '${id}'`;
    expect(await constraintOf(to('completed'))).toBe('orders_status_transition_ck');
    expect(await constraintOf(to('pending_payment'))).toBeNull();
    expect(await constraintOf(to('confirmed'))).toBeNull();
    expect(await constraintOf(to('pending_payment'))).toBe('orders_status_transition_ck');
  });

  it('rejects forbidden payment moves; paid needs the verified amount; one open attempt', async () => {
    const id = await order();
    const insert = (provider = 'bank') =>
      `INSERT INTO payments (order_id, provider, method, amount_minor, is_test) VALUES ('${id}', '${provider}', 'online', 1200, false)`;
    expect(await constraintOf(insert('sandbox'))).toBe('payments_sandbox_is_test_ck');
    expect(await constraintOf(insert())).toBeNull();
    expect(await constraintOf(insert())).toBe('payments_one_open_per_order_uq');
    const where = `WHERE order_id = '${id}'`;
    expect(await constraintOf(`UPDATE payments SET status = 'refunded' ${where}`)).toBe(
      'payments_status_transition_ck',
    );
    for (const amount of ['NULL', '1199']) {
      expect(
        await constraintOf(
          `UPDATE payments SET status = 'paid', paid_at = now(), verified_amount_minor = ${amount} ${where}`,
        ),
      ).toBe('payments_paid_requires_verification_ck');
    }
    expect(
      await constraintOf(
        `UPDATE payments SET status = 'paid', paid_at = now(), verified_amount_minor = 1200 ${where}`,
      ),
    ).toBeNull();
  });

  it('guards shipment moves and requires the age check before delivery', async () => {
    const id = await order({ requiresAge: true });
    expect(
      await constraintOf(
        `INSERT INTO shipments (order_id, method_code, method_name, type, price_minor) VALUES ('${id}', 'courier', 'K', 'courier', 200)`,
      ),
    ).toBeNull();
    const to = (s: string, extra = '') =>
      constraintOf(`UPDATE shipments SET status = '${s}'${extra} WHERE order_id = '${id}'`);
    expect(await to('delivered')).toBe('shipments_age_check_required');
    expect(await to('returned')).toBe('shipments_status_transition_ck');
    expect(await to('preparing')).toBeNull();
    expect(await to('out_for_delivery')).toBeNull();
    expect(await to('delivered')).toBe('shipments_age_check_required');
    expect(await to('delivered', ', age_checked_at = now()')).toBe('shipments_age_check_pair_ck');
    expect(
      await to('delivered', `, age_checked_at = now(), age_checked_by_staff_id = '${staffId}'`),
    ).toBeNull();
  });
});

describe('orders', () => {
  it('checks the totals arithmetic and the sum of the lines', async () => {
    const bad = async (o: OrderOptions) => txn(...orderSql(await newId(), o));
    expect(await bad({ total: 1 })).toBe('orders_totals_ck');
    expect(await bad({ subtotal: 999 })).toBe('orders_lines_total_ck');
    expect(await bad({ lines: false })).toBe('orders_lines_total_ck');
    expect(await bad({ lineAge: true })).toBe('orders_lines_total_ck');
    expect(await bad({ requiresAge: true, lineAge: false })).toBe('orders_lines_total_ck');
  });

  it('rejects a line added to a committed order', async () => {
    const id = await order();
    expect(await txn(orderSql(id)[1]!)).toBe('orders_lines_total_ck');
  });

  it('is write-once for money and contact; anonymisation is the only way to change contact', async () => {
    const id = await order();
    const set = (s: string) => constraintOf(`UPDATE orders SET ${s} WHERE id = '${id}'`);
    expect(await set("number = 'MG-2026-999999'")).toBe('orders_immutable_ck');
    expect(await set('delivery_minor = 0, total_minor = 1000')).toBe('orders_immutable_ck');
    expect(await set("contact_name = 'B'")).toBe('orders_immutable_ck');
    expect(await set("locale = 'en'")).toBe('orders_immutable_ck');
    expect(await set("status = 'cancelled'")).toBe('orders_cancelled_at_ck');
    expect(await set("status = 'cancelled', cancelled_at = now()")).toBeNull();
    expect(
      await set(
        'anonymised_at = now(), contact_email = NULL, contact_phone = NULL, contact_name = NULL',
      ),
    ).toBeNull();
    expect(await set('anonymised_at = NULL')).not.toBeNull();
  });

  it('keeps lines and addresses immutable, apart from FK nulling and anonymisation', async () => {
    const id = await order();
    const where = `WHERE order_id = '${id}'`;
    const immutable = 'order_lines_immutable_ck';
    expect(await constraintOf(`UPDATE order_lines SET quantity = 3 ${where}`)).toBe(immutable);
    expect(await constraintOf(`DELETE FROM order_lines ${where}`)).toBe(immutable);
    expect(await constraintOf(`UPDATE order_lines SET variant_id = NULL ${where}`)).toBeNull();
    const [row] = await sqlRows(h, `SELECT line_total_minor::int AS t FROM order_lines ${where}`);
    expect(row?.t).toBe(1000);

    expect(await constraintOf(`INSERT INTO order_addresses (order_id) VALUES ('${id}')`)).toBe(
      'order_addresses_required_ck',
    );
    await sqlRows(
      h,
      `INSERT INTO order_addresses (order_id, recipient_name, phone, city, street_line) VALUES ('${id}', 'A', '+994000000000', 'Bakı', 'x')`,
    );
    const erase = `UPDATE order_addresses SET recipient_name = NULL, street_line = NULL ${where}`;
    expect(await constraintOf(erase)).toBe('order_addresses_immutable_ck');
    await sqlRows(h, `UPDATE orders SET anonymised_at = now() WHERE id = '${id}'`);
    expect(await constraintOf(erase)).toBeNull();
    expect(await constraintOf(`DELETE FROM order_addresses ${where}`)).toBe(
      'order_addresses_immutable_ck',
    );
    expect(await constraintOf(`DELETE FROM orders WHERE id = '${id}'`)).toMatch(/_order_id_fk$/);
  });

  it('erases a gift message only once the order is anonymised', async () => {
    const id = await newId();
    const [insertOrder, insertLine] = orderSql(id);
    expect(
      await txn(
        insertOrder!,
        insertLine!,
        `INSERT INTO order_lines (order_id, type, name_snapshot, sku_snapshot, unit_price_minor, quantity, gift_message)
         VALUES ('${id}', 'variant', 'n', 's', 0, 1, 'hello')`,
      ),
    ).toBeNull();
    const set = (s: string) =>
      constraintOf(
        `UPDATE order_lines SET ${s} WHERE order_id = '${id}' AND gift_message = 'hello'`,
      );
    expect(await set('gift_message = NULL')).toBe('order_lines_immutable_ck');
    await sqlRows(h, `UPDATE orders SET anonymised_at = now() WHERE id = '${id}'`);
    expect(await set("gift_message = 'other'")).toBe('order_lines_immutable_ck');
    expect(await set('gift_message = NULL, quantity = 2')).toBe('order_lines_immutable_ck');
    expect(await set('gift_message = NULL')).toBeNull();
  });

  it('keeps status events append-only', async () => {
    const id = await order();
    await sqlRows(
      h,
      `INSERT INTO order_status_events (order_id, kind, to_status, actor_type) VALUES ('${id}', 'order', 'pending_payment', 'system')`,
    );
    const where = `WHERE order_id = '${id}'`;
    expect(await constraintOf(`UPDATE order_status_events SET reason = 'x' ${where}`)).toBe(
      '55000',
    );
    expect(await constraintOf(`DELETE FROM order_status_events ${where}`)).toBe('55000');
  });

  it('accepts only 32-byte access token hashes and known origins', async () => {
    const id = await order();
    const insert = (hash: string, origin = 'checkout') =>
      `INSERT INTO order_access_tokens (order_id, token_hash, origin, expires_at) VALUES ('${id}', ${hash}, '${origin}', now() + interval '1 hour')`;
    expect(await constraintOf(insert(hex(31)))).toBe('order_access_tokens_token_hash_ck');
    expect(await constraintOf(insert(hex(33)))).toBe('order_access_tokens_token_hash_ck');
    expect(await constraintOf(insert(uniqueHash(), 'admin'))).toBe('order_access_tokens_origin_ck');
    expect(await constraintOf(insert(uniqueHash(), 'lookup'))).toBeNull();
  });
});

describe('reservations and stock', () => {
  it('cannot reserve beyond on_hand; one reservation per order and item', async () => {
    expect(
      await constraintOf(
        `UPDATE inventory_items SET reserved = on_hand + 1 WHERE id = '${itemId}'`,
      ),
    ).toBe('inventory_items_reserved_le_on_hand_ck');
    const id = await order();
    const insert = `INSERT INTO stock_reservations (order_id, inventory_item_id, quantity, expires_at) VALUES ('${id}', '${itemId}', 1, now() + interval '30 minutes')`;
    expect(await constraintOf(insert)).toBeNull();
    expect(await constraintOf(insert)).toBe('stock_reservations_order_item_uq');
    expect(
      await constraintOf(
        `UPDATE stock_reservations SET status = 'released' WHERE order_id = '${id}'`,
      ),
    ).toBe('stock_reservations_resolved_ck');
  });

  it('ties ledger rows to existing reservations and orders', async () => {
    const missing = '00000000-0000-7000-8000-000000000000';
    const movement = (column: string) =>
      `INSERT INTO inventory_movements (inventory_item_id, type, delta_on_hand, delta_reserved, on_hand_after, reserved_after, ${column})
       VALUES ('${itemId}', 'reservation', 0, 1, 5, 1, '${missing}')`;
    expect(await constraintOf(movement('order_id'))).toBe('inventory_movements_order_id_fk');
    expect(await constraintOf(movement('reservation_id'))).toBe(
      'inventory_movements_reservation_id_fk',
    );
  });
});

describe('carts', () => {
  it('enforces one owner, quantity and gift message length, and line shape', async () => {
    expect(await constraintOf('INSERT INTO carts (expires_at) VALUES (now())')).toBe(
      'carts_one_owner_ck',
    );
    expect(
      await constraintOf(
        `INSERT INTO carts (guest_token_hash, expires_at) VALUES (${hex(31)}, now())`,
      ),
    ).toBe('carts_guest_token_hash_ck');
    const c = await cart();
    expect(await constraintOf(line(c, variantId, 101))).toBe('cart_lines_quantity_ck');
    expect(await constraintOf(line(c, variantId, 0))).toBe('cart_lines_quantity_ck');
    expect(await constraintOf(line(c, variantId, 1, "repeat('ə', 201)"))).toBe(
      'cart_lines_gift_message_ck',
    );
    expect(await constraintOf(line(c, variantId, 1, "repeat('ə', 200)"))).toBeNull();
    expect(
      await constraintOf(
        `INSERT INTO cart_lines (cart_id, type, variant_id, packaging_option_id, quantity) VALUES ('${c}', 'custom_box', '${variantId}', '${packagingId}', 1)`,
      ),
    ).toBe('cart_lines_shape_ck');
  });

  it('limits a cart to 50 lines but still upserts an existing line', async () => {
    const c = await cart();
    const [first] = await fillCart(c, 50);
    expect(await constraintOf(line(c, variantId))).toBe('cart_lines_limit_ck');
    expect(
      await constraintOf(
        `${line(c, first!, 2)} ON CONFLICT (cart_id, variant_id) WHERE type = 'variant' DO UPDATE SET quantity = excluded.quantity`,
      ),
    ).toBeNull();
    const other = await cart();
    await sqlRows(h, line(other, variantId));
    expect(
      await constraintOf(`UPDATE cart_lines SET cart_id = '${c}' WHERE cart_id = '${other}'`),
    ).toBe('cart_lines_limit_ck');
  });

  it('deleting a converted cart or an order customer nulls the references only', async () => {
    const customer = await idOf(
      `INSERT INTO customers (email, password_hash, full_name, terms_accepted_at) VALUES ('c-${run}@example.invalid', 'x', 'C', now()) RETURNING id::text AS id`,
    );
    const c = await cart();
    const id = await order({ customerId: customer, cartId: c });
    expect(await constraintOf(`DELETE FROM carts WHERE id = '${c}'`)).toBeNull();
    expect(await constraintOf(`DELETE FROM customers WHERE id = '${customer}'`)).toBeNull();
    const [row] = await sqlRows(h, `SELECT customer_id, cart_id FROM orders WHERE id = '${id}'`);
    expect(row).toEqual({ customer_id: null, cart_id: null });
  });
});

describe('delivery', () => {
  it('one zone per area (NULL district included) and pickup points only on pickup methods', async () => {
    const zone = await idOf('INSERT INTO delivery_zones DEFAULT VALUES RETURNING id::text AS id');
    const area = `INSERT INTO delivery_zone_areas (zone_id, city) VALUES ('${zone}', 'c-${run}')`;
    expect(await constraintOf(area)).toBeNull();
    expect(await constraintOf(area)).toBe('delivery_zone_areas_city_district_uq');
    const method = await idOf(
      `INSERT INTO delivery_methods (code, type) VALUES ('m-${run}', 'courier') RETURNING id::text AS id`,
    );
    expect(await constraintOf(`INSERT INTO pickup_points (method_id) VALUES ('${method}')`)).toBe(
      'pickup_points_method_fk',
    );
    expect(
      await txn(
        `INSERT INTO delivery_zone_translations (zone_id, locale, name) VALUES ('${zone}', 'en', 'x')`,
      ),
    ).toBe('delivery_zone_translations_az_required');
  });

  it.skipIf(url)('seeds the Q-04 interim default once, marked as demo', async () => {
    const before = await sqlRows(h, "SELECT 1 FROM delivery_methods WHERE code = 'courier'");
    expect(before).toHaveLength(0); // never seeded by migration
    await runSeeds(h.db, { appEnv: 'test' });
    await runSeeds(h.db, { appEnv: 'test' });
    const rows = await sqlRows(
      h,
      `SELECT m.type, m.is_demo, r.price_minor::int AS price, t.name, a.city
       FROM delivery_methods m JOIN delivery_rates r ON r.method_id = m.id
       JOIN delivery_zone_translations t ON t.zone_id = r.zone_id AND t.locale = 'az'
       JOIN delivery_zone_areas a ON a.zone_id = r.zone_id
       WHERE m.code = 'courier'`,
    );
    expect(rows).toEqual([
      { type: 'courier', is_demo: true, price: 0, name: '[DEMO] Bakı', city: 'Bakı' },
    ]);
  });
});

describe('upgrade of an already migrated database', () => {
  it('migrates from 0013 with ledger rows present, then is a no-op', async () => {
    const dir = `${mkdtempSync(join(tmpdir(), 'mg-upgrade-'))}/`;
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    const journalPath = `${dir}meta/_journal.json`;
    const full = readFileSync(journalPath, 'utf8');
    const journal = JSON.parse(full) as { entries: { idx: number }[] };
    writeFileSync(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 13) }),
    );
    const db = await createEmptyDb();
    try {
      await runMigrations(db, { dir });
      await sqlRows(
        db,
        `WITH p AS (INSERT INTO products (kind) VALUES ('standard') RETURNING id),
          v AS (INSERT INTO product_variants (product_id, product_kind, sku, price_minor) SELECT id, 'standard', 'UP-1', 1 FROM p RETURNING id),
          i AS (INSERT INTO inventory_items (variant_id, on_hand) SELECT id, 3 FROM v RETURNING id)
         INSERT INTO inventory_movements (inventory_item_id, type, delta_on_hand, delta_reserved, on_hand_after, reserved_after, reason)
         SELECT id, 'adjustment', 3, 0, 3, 0, 'opening' FROM i`,
      );
      writeFileSync(journalPath, full);
      const upgraded = await runMigrations(db, { dir });
      expect(upgraded.alreadyApplied).toBe(14);
      expect(upgraded.applied.map((t) => t.slice(0, 4))).toEqual([
        '0014',
        '0015',
        '0016',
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
      const [kept] = await sqlRows(db, 'SELECT count(*)::int AS n FROM inventory_movements');
      expect(kept?.n).toBe(1);
      const unvalidated = await sqlRows(
        db,
        'SELECT conname FROM pg_constraint WHERE NOT convalidated',
      );
      expect(unvalidated).toEqual([]);
    } finally {
      await db.close();
    }
  });
});

/** READ COMMITTED, separate connections. */
describe.skipIf(!url)('concurrency (real PostgreSQL)', () => {
  it('sells the last unit exactly once across 50 transactions', async () => {
    const v = await variant();
    const item = await idOf(
      `INSERT INTO inventory_items (variant_id, on_hand) VALUES ('${v}', 1) RETURNING id::text AS id`,
    );
    const reserve = async () => {
      const conn = await h.runner();
      try {
        await conn.run('BEGIN');
        await conn.run("SET LOCAL lock_timeout = '3s'");
        const rows = await conn.run(
          `UPDATE inventory_items SET reserved = reserved + 1 WHERE id = '${item}' AND on_hand - reserved >= 1 RETURNING reserved`,
        );
        await conn.run('COMMIT');
        return rows.length;
      } finally {
        await conn.release();
      }
    };
    const results = await Promise.all(Array.from({ length: 50 }, reserve));
    expect(results.filter((n) => n === 1)).toHaveLength(1);
  });

  it('parallel inserts cannot pass the 50-line cart limit', async () => {
    const c = await cart();
    await fillCart(c, 49);
    const variants = [];
    for (let i = 0; i < 8; i++) variants.push(await variant());
    const results = await Promise.all(variants.map((v) => constraintOf(line(c, v))));
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.filter((r) => r === 'cart_lines_limit_ck')).toHaveLength(7);
  });
});
