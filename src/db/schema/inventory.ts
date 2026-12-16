import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { productVariants } from './catalog';
import { staffUsers } from './identity';
import { orders } from './orders';
import { packagingOptions } from './packaging';
import { tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/**
 * Stock per standard variant (schema.md section 6). Packaging stock (`packaging_option_id`, FK to
 * `packaging_options` since M4). Owner: inventory.
 */
export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: id(),
    variantId: uuid('variant_id'),
    // Only standard variants can be stocked: NULL unless variant_id is set, then pinned by the composite FK.
    variantKind: text('variant_kind').generatedAlwaysAs(
      sql`CASE WHEN variant_id IS NOT NULL THEN 'standard' END`,
    ),
    packagingOptionId: uuid('packaging_option_id'),
    onHand: integer('on_hand').notNull(),
    reserved: integer().notNull().default(0),
    available: integer().generatedAlwaysAs(sql`on_hand - reserved`),
    lowStockThreshold: integer('low_stock_threshold'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('inventory_items_variant_id_uq').on(t.variantId),
    unique('inventory_items_packaging_option_id_uq').on(t.packagingOptionId),
    foreignKey({
      name: 'inventory_items_variant_fk',
      columns: [t.variantId, t.variantKind],
      foreignColumns: [productVariants.id, productVariants.productKind],
    }).onDelete('restrict'),
    foreignKey({
      name: 'inventory_items_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('restrict'),
    check('inventory_items_on_hand_ck', sql`${t.onHand} >= 0`),
    check('inventory_items_reserved_ck', sql`${t.reserved} >= 0`),
    check('inventory_items_low_stock_threshold_ck', sql`${t.lowStockThreshold} >= 0`),
    check(
      'inventory_items_one_target_ck',
      sql`num_nonnulls(${t.variantId}, ${t.packagingOptionId}) = 1`,
    ),
    check('inventory_items_reserved_le_on_hand_ck', sql`${t.reserved} <= ${t.onHand}`),
    // Q-LIST-6
    index('inventory_items_available_idx')
      .on(t.variantId)
      .where(sql`${t.available} > 0`),
    // Q-ADM-4
    index('inventory_items_low_idx').on(t.available),
  ],
);

/** One reservation per order and stock item (schema.md section 6, M5). */
export const stockReservations = pgTable(
  'stock_reservations',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    inventoryItemId: uuid('inventory_item_id').notNull(),
    quantity: integer().notNull(),
    status: text().notNull().default('active'),
    expiresAt: tstz('expires_at').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    resolvedAt: tstz('resolved_at'),
  },
  (t) => [
    foreignKey({
      name: 'stock_reservations_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stock_reservations_item_fk',
      columns: [t.inventoryItemId],
      foreignColumns: [inventoryItems.id],
    }).onDelete('restrict'),
    unique('stock_reservations_order_item_uq').on(t.orderId, t.inventoryItemId),
    check('stock_reservations_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 10000`),
    check('stock_reservations_status_ck', sql`${t.status} IN ('active','converted','released')`),
    check(
      'stock_reservations_resolved_ck',
      sql`(${t.status} = 'active') = (${t.resolvedAt} IS NULL)`,
    ),
    check('stock_reservations_expires_ck', sql`${t.expiresAt} > ${t.createdAt}`),
    // Q-CHK-2
    index('stock_reservations_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'active'`),
    index('stock_reservations_item_idx').on(t.inventoryItemId),
  ],
);

/**
 * Append-only stock ledger (schema.md sections 3 and 6; triggers in 0010, grants in scripts/db/grants.sql).
 */
export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: id(),
    inventoryItemId: uuid('inventory_item_id').notNull(),
    type: text().notNull(),
    deltaOnHand: integer('delta_on_hand').notNull(),
    deltaReserved: integer('delta_reserved').notNull(),
    onHandAfter: integer('on_hand_after').notNull(),
    reservedAfter: integer('reserved_after').notNull(),
    reason: text(),
    reservationId: uuid('reservation_id'),
    orderId: uuid('order_id'),
    staffUserId: uuid('staff_user_id'),
    at: tstz('at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'inventory_movements_item_fk',
      columns: [t.inventoryItemId],
      foreignColumns: [inventoryItems.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'inventory_movements_reservation_id_fk',
      columns: [t.reservationId],
      foreignColumns: [stockReservations.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'inventory_movements_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    // SET NULL is blocked by the append-only trigger: staff are disabled, never hard-deleted.
    foreignKey({
      name: 'inventory_movements_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
    check(
      'inventory_movements_type_ck',
      sql`${t.type} IN ('adjustment','reservation','release','sale','return')`,
    ),
    check(
      'inventory_movements_type_shape_ck',
      sql`(${t.type} = 'adjustment' AND ${t.deltaReserved} = 0 AND ${t.deltaOnHand} <> 0)
        OR (${t.type} = 'reservation' AND ${t.deltaOnHand} = 0 AND ${t.deltaReserved} > 0)
        OR (${t.type} = 'release' AND ${t.deltaOnHand} = 0 AND ${t.deltaReserved} < 0)
        OR (${t.type} = 'sale' AND ${t.deltaOnHand} < 0 AND ${t.deltaReserved} = ${t.deltaOnHand})
        OR (${t.type} = 'return' AND ${t.deltaReserved} = 0 AND ${t.deltaOnHand} > 0)`,
    ),
    check(
      'inventory_movements_after_ck',
      sql`${t.onHandAfter} >= 0 AND ${t.reservedAfter} >= 0 AND ${t.reservedAfter} <= ${t.onHandAfter}`,
    ),
    check('inventory_movements_reason_ck', sql`char_length(${t.reason}) <= 300`),
    check(
      'inventory_movements_adjustment_reason_ck',
      sql`${t.type} <> 'adjustment' OR (${t.reason} IS NOT NULL AND char_length(${t.reason}) >= 3)`,
    ),
    // Q-ADM-7
    index('inventory_movements_item_idx').on(t.inventoryItemId, t.at.desc(), t.id.desc()),
    index('inventory_movements_order_idx')
      .on(t.orderId)
      .where(sql`${t.orderId} IS NOT NULL`),
    index('inventory_movements_reservation_idx')
      .on(t.reservationId)
      .where(sql`${t.reservationId} IS NOT NULL`),
    index('inventory_movements_staff_idx')
      .on(t.staffUserId)
      .where(sql`${t.staffUserId} IS NOT NULL`),
  ],
);
