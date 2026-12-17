import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { countRedemption, releaseRedemption, reserveRedemption } from '@/server/promotions';
import { createMigratedDb, sqlRows } from '../db/helpers';

/** Redemption usage service on migrated PGlite. Synthetic data only. */
const run = Math.random().toString(36).slice(2, 8).toUpperCase();
let h: DbHandle;
const NOW = new Date('2026-12-17T10:00:00Z');

const one = async (q: string): Promise<string> => String((await sqlRows(h, q))[0]?.id);

let variantId = '';

/** Orders must carry matching lines (deferred integrity trigger), so insert both in one transaction. */
async function newOrder(): Promise<string> {
  const id = String((await sqlRows(h, 'SELECT uuidv7()::text AS id'))[0]?.id);
  const conn = await h.runner();
  try {
    await conn.run('BEGIN');
    await conn.run(
      `INSERT INTO orders (id, number, contact_email, contact_phone, contact_name, payment_status, payment_method,
         subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor, is_test, terms_accepted_at, locale,
         requires_age_check)
       VALUES ('${id}', 'MG-2026-' || lpad((floor(random()*1e12))::bigint::text, 12, '0'),
         'a@example.invalid', '+994000000000', 'A', 'initiated', 'online', 1000, 0, 200, 0, 1200, true, now(), 'az', false)`,
    );
    await conn.run(
      `INSERT INTO order_lines (order_id, type, variant_id, name_snapshot, sku_snapshot, unit_price_minor, quantity, age_restricted)
       VALUES ('${id}', 'variant', '${variantId}', 'n', 's', 500, 2, false)`,
    );
    await conn.run('COMMIT');
  } catch (e) {
    await conn.run('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    await conn.release();
  }
  return id;
}

/** Sequential on purpose: PGlite has a single connection. */
async function newOrders(n: number): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(await newOrder());
  return out;
}

const newPromo = (totalLimit: string, perCustomer = 'NULL'): Promise<string> =>
  one(`INSERT INTO promotions (name, kind, value, starts_at, status, usage_limit_total, usage_limit_per_customer)
       VALUES ('U-${run}', 'order_percent', 1000, now(), 'active', ${totalLimit}, ${perCustomer})
       RETURNING id::text AS id`);

const newCustomer = (): Promise<string> =>
  one(`INSERT INTO customers (email, password_hash, full_name, terms_accepted_at)
       VALUES ('u-' || md5(random()::text) || '@example.invalid', 'x', 'C', now()) RETURNING id::text AS id`);

const state = async (orderId: string): Promise<string | undefined> =>
  (await sqlRows(h, `SELECT state FROM promotion_redemptions WHERE order_id = '${orderId}'`))[0]
    ?.state as string | undefined;

beforeAll(async () => {
  h = await createMigratedDb();
  const product = await one(
    `INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
  );
  variantId = await one(
    `INSERT INTO product_variants (product_id, product_kind, sku, price_minor)
     VALUES ('${product}', 'standard', 'PU-${run}', 500) RETURNING id::text AS id`,
  );
});
afterAll(async () => {
  await h.close();
});

describe('reserveRedemption', () => {
  it('concurrent reserves never exceed the total limit', async () => {
    const promotionId = await newPromo('3');
    const orders = await newOrders(8);
    const results = await Promise.all(
      orders.map((orderId) => reserveRedemption(h.db, { promotionId, orderId })),
    );
    expect(results.filter((r) => r === 'reserved')).toHaveLength(3);
    expect(results.filter((r) => r === 'limit_reached')).toHaveLength(5);
    const [row] = await sqlRows(
      h,
      `SELECT count(*)::int AS n FROM promotion_redemptions WHERE promotion_id = '${promotionId}'`,
    );
    expect(row?.n).toBe(3);
  });

  it('is idempotent per order id', async () => {
    const promotionId = await newPromo('1');
    const orderId = await newOrder();
    expect(await reserveRedemption(h.db, { promotionId, orderId })).toBe('reserved');
    expect(await reserveRedemption(h.db, { promotionId, orderId })).toBe('already_reserved');
  });

  it('enforces the per-customer limit under concurrency', async () => {
    const promotionId = await newPromo('NULL', '2');
    const [c1, c2] = [await newCustomer(), await newCustomer()];
    const orders = await newOrders(5);
    const results = await Promise.all(
      orders.map((orderId) => reserveRedemption(h.db, { promotionId, orderId, customerId: c1 })),
    );
    expect(results.filter((r) => r === 'reserved')).toHaveLength(2);
    const other = await newOrder();
    expect(await reserveRedemption(h.db, { promotionId, orderId: other, customerId: c2 })).toBe(
      'reserved',
    );
  });

  it('enforces the coupon-level total limit', async () => {
    const promotionId = await newPromo('NULL');
    const couponId = await one(
      `INSERT INTO coupons (promotion_id, code, usage_limit_total)
       VALUES ('${promotionId}', 'CP${run}', 1) RETURNING id::text AS id`,
    );
    const [o1, o2] = [await newOrder(), await newOrder()];
    expect(await reserveRedemption(h.db, { promotionId, couponId, orderId: o1 })).toBe('reserved');
    expect(await reserveRedemption(h.db, { promotionId, couponId, orderId: o2 })).toBe(
      'limit_reached',
    );
  });

  it('rejects an unknown promotion without inserting', async () => {
    const orderId = await newOrder();
    const missing = '00000000-0000-7000-8000-000000000000';
    expect(await reserveRedemption(h.db, { promotionId: missing, orderId })).toBe('limit_reached');
    expect(await state(orderId)).toBeUndefined();
  });
});

describe('count and release', () => {
  it('count is idempotent and release frees the slot', async () => {
    const promotionId = await newPromo('1');
    const [o1, o2] = [await newOrder(), await newOrder()];
    expect(await reserveRedemption(h.db, { promotionId, orderId: o1 })).toBe('reserved');
    expect(await countRedemption(h.db, o1, NOW)).toBe(true);
    expect(await countRedemption(h.db, o1, NOW)).toBe(false);
    expect(await state(o1)).toBe('counted');
    expect(await reserveRedemption(h.db, { promotionId, orderId: o2 })).toBe('limit_reached');

    expect(await releaseRedemption(h.db, o1, NOW)).toBe(true);
    expect(await releaseRedemption(h.db, o1, NOW)).toBe(false);
    expect(await countRedemption(h.db, o1, NOW)).toBe(false);
    expect(await state(o1)).toBe('released');
    expect(await reserveRedemption(h.db, { promotionId, orderId: o2 })).toBe('reserved');
  });

  it('are no-ops for an order without a redemption', async () => {
    const orderId = await newOrder();
    expect(await countRedemption(h.db, orderId, NOW)).toBe(false);
    expect(await releaseRedemption(h.db, orderId, NOW)).toBe(false);
  });
});
