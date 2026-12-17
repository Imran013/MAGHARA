import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  type PgTableExtraConfigValue,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { categories, products } from './catalog';
import { customers, staffUsers } from './identity';
import { moneyMinor } from './money';
import { orders } from './orders';
import { tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/**
 * Promotions (Q-11, M8). One promotion applies per order. `value` is basis points for the
 * `*_percent` kinds (1..10000), qepik for the `*_fixed` kinds, and NULL for `free_delivery`.
 * starts_at/ends_at are timestamptz; Asia/Baku is a presentation concern. Owner: promotions.
 */
export const promotions = pgTable(
  'promotions',
  {
    id: id(),
    name: text().notNull(),
    kind: text().notNull(),
    value: integer(),
    minOrderMinor: moneyMinor('min_order_minor').notNull().default(0),
    startsAt: tstz('starts_at').notNull(),
    endsAt: tstz('ends_at'),
    status: text().notNull().default('draft'),
    isAutomatic: boolean('is_automatic').notNull().default(false),
    usageLimitTotal: integer('usage_limit_total'),
    usageLimitPerCustomer: integer('usage_limit_per_customer'),
    version: integer().notNull().default(1),
    createdByStaffId: uuid('created_by_staff_id'),
    updatedByStaffId: uuid('updated_by_staff_id'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'promotions_created_by_staff_id_fk',
      columns: [t.createdByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'promotions_updated_by_staff_id_fk',
      columns: [t.updatedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    check('promotions_name_ck', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check(
      'promotions_kind_ck',
      sql`${t.kind} IN ('order_percent','order_fixed','product_percent','product_fixed','free_delivery')`,
    ),
    check('promotions_status_ck', sql`${t.status} IN ('draft','active','archived')`),
    check(
      'promotions_value_ck',
      sql`coalesce(
        (${t.kind} IN ('order_percent','product_percent') AND ${t.value} BETWEEN 1 AND 10000)
        OR (${t.kind} IN ('order_fixed','product_fixed') AND ${t.value} > 0)
        OR (${t.kind} = 'free_delivery' AND ${t.value} IS NULL), false)`,
    ),
    check('promotions_period_ck', sql`${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
    check(
      'promotions_usage_limit_total_ck',
      sql`${t.usageLimitTotal} IS NULL OR ${t.usageLimitTotal} > 0`,
    ),
    check(
      'promotions_usage_limit_per_customer_ck',
      sql`${t.usageLimitPerCustomer} IS NULL OR ${t.usageLimitPerCustomer} > 0`,
    ),
    index('promotions_automatic_active_idx')
      .on(t.startsAt)
      .where(sql`${t.status} = 'active' AND ${t.isAutomatic}`),
  ],
);

/** Scope rows for the `product_*` kinds: exactly one of product_id / category_id per row. */
export const promotionTargets = pgTable(
  'promotion_targets',
  {
    id: id(),
    promotionId: uuid('promotion_id').notNull(),
    productId: uuid('product_id'),
    categoryId: uuid('category_id'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'promotion_targets_promotion_id_fk',
      columns: [t.promotionId],
      foreignColumns: [promotions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'promotion_targets_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'promotion_targets_category_id_fk',
      columns: [t.categoryId],
      foreignColumns: [categories.id],
    }).onDelete('restrict'),
    check(
      'promotion_targets_one_target_ck',
      sql`(${t.productId} IS NOT NULL) <> (${t.categoryId} IS NOT NULL)`,
    ),
    uniqueIndex('promotion_targets_product_uq')
      .on(t.promotionId, t.productId)
      .where(sql`${t.productId} IS NOT NULL`),
    uniqueIndex('promotion_targets_category_uq')
      .on(t.promotionId, t.categoryId)
      .where(sql`${t.categoryId} IS NOT NULL`),
    index('promotion_targets_product_idx').on(t.productId),
    index('promotion_targets_category_idx').on(t.categoryId),
  ],
);

/**
 * Coupon codes. `code` is stored upper-cased and trimmed (CHECK enforces it), so the plain
 * unique constraint is case-insensitive; the service must normalise with upper(btrim(input)).
 * Codes are marketing-sensitive values: never granted to analytics roles.
 */
export const coupons = pgTable(
  'coupons',
  {
    id: id(),
    promotionId: uuid('promotion_id').notNull(),
    code: text().notNull(),
    status: text().notNull().default('active'),
    usageLimitTotal: integer('usage_limit_total'),
    usageLimitPerCustomer: integer('usage_limit_per_customer'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'coupons_promotion_id_fk',
      columns: [t.promotionId],
      foreignColumns: [promotions.id],
    }).onDelete('restrict'),
    unique('coupons_code_uq').on(t.code),
    check(
      'coupons_code_ck',
      sql`${t.code} = upper(btrim(${t.code})) AND ${t.code} ~ '^[A-Z0-9_-]{3,40}$'`,
    ),
    check('coupons_status_ck', sql`${t.status} IN ('active','disabled')`),
    check(
      'coupons_usage_limit_total_ck',
      sql`${t.usageLimitTotal} IS NULL OR ${t.usageLimitTotal} > 0`,
    ),
    check(
      'coupons_usage_limit_per_customer_ck',
      sql`${t.usageLimitPerCustomer} IS NULL OR ${t.usageLimitPerCustomer} > 0`,
    ),
    index('coupons_promotion_id_idx').on(t.promotionId),
  ],
);

/**
 * Redemptions. state: reserved (order placed) -> counted (order paid) | released (cancel/expiry).
 * `reserved` and `counted` rows both occupy a limit slot so concurrent checkouts cannot oversell
 * the last use; the spec "usage counts when paid" is the counted transition, released frees it.
 * order_id is unique: one promotion per order.
 *
 * Intended atomic limit check (one statement in the order transaction, after
 * SELECT ... FROM promotions WHERE id = $promo FOR UPDATE so concurrent reservations serialise):
 *   INSERT INTO promotion_redemptions (promotion_id, coupon_id, order_id, customer_id, state)
 *   SELECT $promo, $coupon, $order, $customer, 'reserved'
 *   WHERE ( SELECT count(*) FROM promotion_redemptions
 *            WHERE promotion_id = $promo AND state IN ('reserved','counted') )
 *           < coalesce((SELECT usage_limit_total FROM promotions WHERE id = $promo), 2147483647)
 *     AND ( $customer IS NULL OR (SELECT count(*) FROM promotion_redemptions
 *            WHERE promotion_id = $promo AND customer_id = $customer
 *              AND state IN ('reserved','counted'))
 *           < coalesce((SELECT usage_limit_per_customer FROM promotions WHERE id = $promo), 2147483647) )
 *   ON CONFLICT (order_id) DO NOTHING
 *   RETURNING id;     -- zero rows => limit reached (or order already has a redemption)
 * Paid:   UPDATE promotion_redemptions SET state='counted', counted_at=now() WHERE order_id=$o AND state='reserved'
 * Cancel: UPDATE promotion_redemptions SET state='released', released_at=now() WHERE order_id=$o AND state IN ('reserved','counted')
 * Coupon-level limits use the same pattern filtered by coupon_id.
 */
export const promotionRedemptions = pgTable(
  'promotion_redemptions',
  {
    id: id(),
    promotionId: uuid('promotion_id').notNull(),
    couponId: uuid('coupon_id'),
    orderId: uuid('order_id').notNull(),
    customerId: uuid('customer_id'),
    state: text().notNull().default('reserved'),
    reservedAt: tstz('reserved_at').notNull().defaultNow(),
    countedAt: tstz('counted_at'),
    releasedAt: tstz('released_at'),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'promotion_redemptions_promotion_id_fk',
      columns: [t.promotionId],
      foreignColumns: [promotions.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'promotion_redemptions_coupon_id_fk',
      columns: [t.couponId],
      foreignColumns: [coupons.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'promotion_redemptions_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'promotion_redemptions_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('set null'),
    unique('promotion_redemptions_order_id_uq').on(t.orderId),
    check('promotion_redemptions_state_ck', sql`${t.state} IN ('reserved','counted','released')`),
    check(
      'promotion_redemptions_state_ts_ck',
      sql`(${t.state} <> 'counted' OR ${t.countedAt} IS NOT NULL)
        AND (${t.state} <> 'released' OR ${t.releasedAt} IS NOT NULL)`,
    ),
    index('promotion_redemptions_promotion_state_idx').on(t.promotionId, t.state),
    index('promotion_redemptions_customer_idx')
      .on(t.promotionId, t.customerId)
      .where(sql`${t.customerId} IS NOT NULL`),
    index('promotion_redemptions_coupon_idx')
      .on(t.couponId, t.state)
      .where(sql`${t.couponId} IS NOT NULL`),
  ],
);
