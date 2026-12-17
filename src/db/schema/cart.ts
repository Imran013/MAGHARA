import { sql } from 'drizzle-orm';
import {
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
import { productVariants } from './catalog';
import { customers } from './identity';
import { orders } from './orders';
import { packagingOptions } from './packaging';
import { coupons } from './promotions';
import { bytea, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Carts (schema.md section 10, M5). No prices are stored. Owner: cart. */
export const carts = pgTable(
  'carts',
  {
    id: id(),
    customerId: uuid('customer_id'),
    guestTokenHash: bytea('guest_token_hash'),
    status: text().notNull().default('active'),
    // Lazy reference (promotions.ts imports orders, which imports cart).
    couponId: uuid('coupon_id').references(() => coupons.id, { onDelete: 'restrict' }),
    expiresAt: tstz('expires_at').notNull(),
    convertedOrderId: uuid('converted_order_id'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'carts_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'carts_converted_order_id_fk',
      columns: [t.convertedOrderId],
      foreignColumns: [orders.id],
    }).onDelete('set null'),
    unique('carts_guest_token_hash_uq').on(t.guestTokenHash),
    check('carts_guest_token_hash_ck', sql`octet_length(${t.guestTokenHash}) = 32`),
    check('carts_one_owner_ck', sql`num_nonnulls(${t.customerId}, ${t.guestTokenHash}) = 1`),
    check('carts_status_ck', sql`${t.status} IN ('active','converted')`),
    // Q-CHK-7
    uniqueIndex('carts_one_active_per_customer_uq')
      .on(t.customerId)
      .where(sql`${t.status} = 'active' AND ${t.customerId} IS NOT NULL`),
    index('carts_expires_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'active'`),
    index('carts_customer_idx')
      .on(t.customerId)
      .where(sql`${t.customerId} IS NOT NULL`),
    index('carts_converted_order_idx')
      .on(t.convertedOrderId)
      .where(sql`${t.convertedOrderId} IS NOT NULL`),
  ],
);

export const cartLines = pgTable(
  'cart_lines',
  {
    id: id(),
    cartId: uuid('cart_id').notNull(),
    type: text().notNull(),
    variantId: uuid('variant_id'),
    packagingOptionId: uuid('packaging_option_id'),
    quantity: integer().notNull(),
    giftMessage: text('gift_message'),
    position: integer().notNull().default(0),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'cart_lines_cart_id_fk',
      columns: [t.cartId],
      foreignColumns: [carts.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'cart_lines_variant_id_fk',
      columns: [t.variantId],
      foreignColumns: [productVariants.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'cart_lines_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('cascade'),
    unique('cart_lines_id_type_uq').on(t.id, t.type),
    check('cart_lines_type_ck', sql`${t.type} IN ('variant','custom_box')`),
    check(
      'cart_lines_shape_ck',
      sql`(${t.type} = 'variant' AND ${t.variantId} IS NOT NULL AND ${t.packagingOptionId} IS NULL)
        OR (${t.type} = 'custom_box' AND ${t.variantId} IS NULL AND ${t.packagingOptionId} IS NOT NULL)`,
    ),
    check('cart_lines_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 100`),
    check('cart_lines_gift_message_ck', sql`char_length(${t.giftMessage}) <= 200`),
    uniqueIndex('cart_lines_cart_variant_uq')
      .on(t.cartId, t.variantId)
      .where(sql`${t.type} = 'variant'`),
    // Q-CHK-8
    index('cart_lines_cart_idx').on(t.cartId, t.position),
    index('cart_lines_variant_idx').on(t.variantId),
    index('cart_lines_packaging_idx')
      .on(t.packagingOptionId)
      .where(sql`${t.packagingOptionId} IS NOT NULL`),
  ],
);

export const cartLineChildren = pgTable(
  'cart_line_children',
  {
    id: id(),
    cartLineId: uuid('cart_line_id').notNull(),
    lineType: text('line_type').generatedAlwaysAs(sql`'custom_box'::text`),
    variantId: uuid('variant_id').notNull(),
    variantKind: text('variant_kind').generatedAlwaysAs(sql`'standard'::text`),
    quantity: integer().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'cart_line_children_line_fk',
      columns: [t.cartLineId, t.lineType],
      foreignColumns: [cartLines.id, cartLines.type],
    }).onDelete('cascade'),
    foreignKey({
      name: 'cart_line_children_variant_fk',
      columns: [t.variantId, t.variantKind],
      foreignColumns: [productVariants.id, productVariants.productKind],
    }).onDelete('cascade'),
    unique('cart_line_children_line_variant_uq').on(t.cartLineId, t.variantId),
    check('cart_line_children_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 100`),
    index('cart_line_children_variant_idx').on(t.variantId),
  ],
);
