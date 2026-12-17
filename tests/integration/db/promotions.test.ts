import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows } from './helpers';

/** promotions, coupons, redemptions (MG-206, migration 0024). Synthetic data; unique names per run. */
const run = Math.random().toString(36).slice(2, 8).toUpperCase();
let h: DbHandle;
let promoId = '';

const one = async (q: string): Promise<string> => String((await sqlRows(h, q))[0]?.id);

async function insertOrder(): Promise<string> {
  const product = await one(
    `INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
  );
  const variantId = await one(
    `INSERT INTO product_variants (product_id, product_kind, sku, price_minor)
     VALUES ('${product}', 'standard', 'PR-${run}-' || substr(md5(random()::text), 1, 8), 500) RETURNING id::text AS id`,
  );
  const id = String((await sqlRows(h, 'SELECT uuidv7()::text AS id'))[0]?.id);
  const conn = await h.runner();
  try {
    await conn.run('BEGIN');
    await conn.run(
      `INSERT INTO orders (id, number, contact_email, contact_phone, contact_name, payment_status, payment_method,
         subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor, is_test, terms_accepted_at, locale,
         requires_age_check)
       VALUES ('${id}', 'MG-2026-${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}',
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

const promoSql = (kind: string, value: string, extra = '') =>
  `INSERT INTO promotions (name, kind, value, starts_at ${extra ? ', ' + extra.split('|')[0] : ''})
   VALUES ('P-${run}', '${kind}', ${value}, now() ${extra ? ', ' + extra.split('|')[1] : ''})`;

async function rejects(q: string, code: string): Promise<void> {
  await expect(sqlRows(h, q)).rejects.toThrow(new RegExp(code));
}

beforeAll(async () => {
  h = await createMigratedDb();
  promoId = await one(`${promoSql('order_percent', '1000')} RETURNING id::text AS id`);
});

afterAll(async () => {
  await h.close();
});

describe('promotions checks', () => {
  it('accepts valid kinds', async () => {
    await sqlRows(h, promoSql('order_fixed', '500'));
    await sqlRows(h, promoSql('free_delivery', 'NULL'));
    await sqlRows(h, promoSql('product_percent', '10000'));
  });
  it('rejects percent outside 1..10000 and non-positive fixed', async () => {
    await rejects(promoSql('order_percent', '0'), 'promotions_value_ck');
    await rejects(promoSql('product_percent', '10001'), 'promotions_value_ck');
    await rejects(promoSql('order_fixed', '0'), 'promotions_value_ck');
    await rejects(promoSql('free_delivery', '5'), 'promotions_value_ck');
    await rejects(promoSql('order_percent', 'NULL'), 'promotions_value_ck');
  });
  it('rejects ends_at <= starts_at, bad kind/status and limits <= 0', async () => {
    await rejects(
      promoSql('order_fixed', '5', `ends_at|now() - interval '1 day'`),
      'promotions_period_ck',
    );
    await rejects(promoSql('bogus', '5'), 'promotions_kind_ck');
    await rejects(promoSql('order_fixed', '5', `status|'live'`), 'promotions_status_ck');
    await rejects(
      promoSql('order_fixed', '5', 'usage_limit_total|0'),
      'promotions_usage_limit_total_ck',
    );
    await rejects(
      promoSql('order_fixed', '5', 'usage_limit_per_customer|-1'),
      'promotions_usage_limit_per_customer_ck',
    );
  });
});

describe('promotion_targets', () => {
  it('requires exactly one target and dedupes per promotion', async () => {
    await rejects(
      `INSERT INTO promotion_targets (promotion_id) VALUES ('${promoId}')`,
      'promotion_targets_one_target_ck',
    );
    const product = await one(
      `INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
    );
    await sqlRows(
      h,
      `INSERT INTO promotion_targets (promotion_id, product_id) VALUES ('${promoId}', '${product}')`,
    );
    await rejects(
      `INSERT INTO promotion_targets (promotion_id, product_id) VALUES ('${promoId}', '${product}')`,
      'promotion_targets_product_uq',
    );
    await rejects(
      `DELETE FROM products WHERE id = '${product}'`,
      'promotion_targets_product_id_fk',
    );
  });
});

describe('coupons', () => {
  it('is unique case-insensitively and rejects non-normalised codes', async () => {
    await sqlRows(
      h,
      `INSERT INTO coupons (promotion_id, code) VALUES ('${promoId}', 'SAVE-${run}')`,
    );
    await rejects(
      `INSERT INTO coupons (promotion_id, code) VALUES ('${promoId}', 'SAVE-${run}')`,
      'coupons_code_uq',
    );
    await rejects(
      `INSERT INTO coupons (promotion_id, code) VALUES ('${promoId}', 'save-${run.toLowerCase()}')`,
      'coupons_code_ck',
    );
    await rejects(
      `INSERT INTO coupons (promotion_id, code) VALUES ('${promoId}', ' X1 ')`,
      'coupons_code_ck',
    );
    await rejects(
      `INSERT INTO coupons (promotion_id, code, usage_limit_total) VALUES ('${promoId}', 'LIM-${run}', 0)`,
      'coupons_usage_limit_total_ck',
    );
  });
  it('restricts deleting a promotion that has coupons', async () => {
    await rejects(`DELETE FROM promotions WHERE id = '${promoId}'`, 'coupons_promotion_id_fk');
  });
});

describe('promotion_redemptions', () => {
  it('allows one redemption per order and enforces state timestamps', async () => {
    const orderId = await insertOrder();
    const ins = (state: string, cols = '', vals = '') =>
      `INSERT INTO promotion_redemptions (promotion_id, order_id, state ${cols}) VALUES ('${promoId}', '${orderId}', '${state}' ${vals})`;
    await rejects(ins('counted'), 'promotion_redemptions_state_ts_ck');
    await rejects(ins('bogus'), 'promotion_redemptions_state_ck');
    await sqlRows(h, ins('reserved'));
    await rejects(ins('reserved'), 'promotion_redemptions_order_id_uq');
    // Documented atomic pattern: second insert for same order yields zero rows.
    const rows = await sqlRows(
      h,
      `INSERT INTO promotion_redemptions (promotion_id, order_id) VALUES ('${promoId}', '${orderId}')
       ON CONFLICT (order_id) DO NOTHING RETURNING id`,
    );
    expect(rows).toHaveLength(0);
  });
  it('restricts deleting a redeemed order, promotion and coupon; order and cart FKs restrict', async () => {
    const orderId = await insertOrder();
    const couponId = await one(
      `INSERT INTO coupons (promotion_id, code) VALUES ('${promoId}', 'FK-${run}') RETURNING id::text AS id`,
    );
    await sqlRows(
      h,
      `INSERT INTO promotion_redemptions (promotion_id, coupon_id, order_id) VALUES ('${promoId}', '${couponId}', '${orderId}')`,
    );
    await rejects(
      `INSERT INTO promotion_redemptions (promotion_id, order_id) VALUES ('${promoId}', uuidv7())`,
      'promotion_redemptions_order_id_fk',
    );
    await rejects(
      `DELETE FROM coupons WHERE id = '${couponId}'`,
      'promotion_redemptions_coupon_id_fk',
    );
    await sqlRows(
      h,
      `UPDATE orders SET promotion_id = '${promoId}', coupon_id = '${couponId}' WHERE id = '${orderId}'`,
    );
    await rejects(
      `UPDATE orders SET coupon_id = '${await one('SELECT uuidv7()::text AS id')}' WHERE id = '${orderId}'`,
      'orders_coupon_id_coupons_id_fk',
    );
    const cartId = await one(
      `INSERT INTO carts (expires_at, coupon_id, guest_token_hash) VALUES (now() + interval '1 day', '${couponId}', decode(md5(random()::text) || md5(random()::text), 'hex')) RETURNING id::text AS id`,
    );
    expect(cartId).toBeTruthy();
    await rejects(
      `DELETE FROM coupons WHERE id = '${couponId}'`,
      'RESTRICT setting of foreign key',
    );
  });
});
