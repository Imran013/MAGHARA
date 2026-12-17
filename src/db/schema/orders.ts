import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  type PgTableExtraConfigValue,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { carts } from './cart';
import { productVariants, products } from './catalog';
import { deliveryMethods, deliveryZones } from './delivery';
import { customers, staffUsers } from './identity';
import { moneyMinor } from './money';
import { packagingOptions } from './packaging';
import { locales } from './platform';
import { coupons, promotions } from './promotions';
import { bytea, tstz } from './types';

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Allowed state-machine moves, seeded by migration; read by the status guard triggers. */
export const statusTransitions = pgTable(
  'status_transitions',
  {
    machine: text().notNull(),
    fromStatus: text('from_status').notNull(),
    toStatus: text('to_status').notNull(),
  },
  (t) => [
    primaryKey({ name: 'status_transitions_pk', columns: [t.machine, t.fromStatus, t.toStatus] }),
    check('status_transitions_machine_ck', sql`${t.machine} IN ('order','payment','delivery')`),
  ],
);

/**
 * Orders (schema.md section 12, M5). Personal data: contact_*, notes_customer. Totals, immutability
 * and status guards are triggers in the M5 custom migration. Owner: orders.
 */
export const orders = pgTable(
  'orders',
  {
    id: id(),
    number: text().notNull(),
    customerId: uuid('customer_id'),
    cartId: uuid('cart_id'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    contactName: text('contact_name'),
    status: text().notNull().default('pending_payment'),
    paymentStatus: text('payment_status').notNull(),
    deliveryStatus: text('delivery_status').notNull().default('not_started'),
    paymentMethod: text('payment_method').notNull(),
    subtotalMinor: moneyMinor('subtotal_minor').notNull(),
    discountMinor: moneyMinor('discount_minor').notNull(),
    deliveryMinor: moneyMinor('delivery_minor').notNull(),
    taxMinor: moneyMinor('tax_minor').notNull(),
    totalMinor: moneyMinor('total_minor').notNull(),
    currency: char({ length: 3 }).notNull().default('AZN'),
    // Lazy references (promotions.ts imports orders); the name/code snapshots stay regardless.
    promotionId: uuid('promotion_id').references(() => promotions.id, { onDelete: 'restrict' }),
    couponId: uuid('coupon_id').references(() => coupons.id, { onDelete: 'restrict' }),
    promotionName: text('promotion_name'),
    couponCode: text('coupon_code'),
    isTest: boolean('is_test').notNull(),
    placedAt: tstz('placed_at').notNull().defaultNow(),
    paidAt: tstz('paid_at'),
    cancelledAt: tstz('cancelled_at'),
    cancelReason: text('cancel_reason'),
    expiredAt: tstz('expired_at'),
    reviewRequiredAt: tstz('review_required_at'),
    reviewReason: text('review_reason'),
    reviewResolvedAt: tstz('review_resolved_at'),
    notesCustomer: text('notes_customer'),
    termsAcceptedAt: tstz('terms_accepted_at').notNull(),
    locale: text().notNull(),
    requiresAgeCheck: boolean('requires_age_check').notNull().default(false),
    ageAttestedAt: tstz('age_attested_at'),
    ageAttestationVersion: text('age_attestation_version'),
    anonymisedAt: tstz('anonymised_at'),
    isDemo: boolean('is_demo').notNull().default(false),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t): PgTableExtraConfigValue[] => [
    foreignKey({
      name: 'orders_customer_id_fk',
      columns: [t.customerId],
      foreignColumns: [customers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'orders_cart_id_fk',
      columns: [t.cartId],
      foreignColumns: [carts.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'orders_locale_fk',
      columns: [t.locale],
      foreignColumns: [locales.code],
    }).onDelete('restrict'),
    unique('orders_number_uq').on(t.number),
    check('orders_number_ck', sql`${t.number} ~ '^[A-Z]{1,8}-[0-9]{4}-[0-9]{6,}$'`),
    check(
      'orders_contact_ck',
      sql`${t.anonymisedAt} IS NOT NULL OR (${t.contactEmail} IS NOT NULL AND ${t.contactPhone} IS NOT NULL AND ${t.contactName} IS NOT NULL)`,
    ),
    check('orders_contact_email_ck', sql`char_length(${t.contactEmail}) <= 254`),
    check('orders_contact_name_ck', sql`char_length(${t.contactName}) <= 120`),
    check(
      'orders_status_ck',
      sql`${t.status} IN ('pending_payment','confirmed','processing','completed','expired','cancelled')`,
    ),
    check(
      'orders_payment_status_ck',
      sql`${t.paymentStatus} IN ('initiated','pending','paid','failed','cancelled','expired','partially_refunded','refunded','failed_verification')`,
    ),
    check(
      'orders_delivery_status_ck',
      sql`${t.deliveryStatus} IN ('not_started','preparing','out_for_delivery','delivered','failed_attempt','returned','ready_for_pickup')`,
    ),
    check('orders_payment_method_ck', sql`${t.paymentMethod} IN ('online','cash_on_delivery')`),
    check('orders_currency_ck', sql`${t.currency} = 'AZN'`),
    check(
      'orders_totals_ck',
      sql`${t.totalMinor} = ${t.subtotalMinor} - ${t.discountMinor} + ${t.deliveryMinor} AND ${t.discountMinor} <= ${t.subtotalMinor}`,
    ),
    check(
      'orders_cancelled_at_ck',
      sql`${t.status} <> 'cancelled' OR ${t.cancelledAt} IS NOT NULL`,
    ),
    check('orders_expired_at_ck', sql`${t.status} <> 'expired' OR ${t.expiredAt} IS NOT NULL`),
    check(
      'orders_review_reason_ck',
      sql`${t.reviewReason} IN ('late_payment','duplicate_payment')`,
    ),
    check(
      'orders_review_pair_ck',
      sql`(${t.reviewRequiredAt} IS NULL) = (${t.reviewReason} IS NULL)`,
    ),
    check(
      'orders_review_resolved_ck',
      sql`${t.reviewResolvedAt} IS NULL OR ${t.reviewRequiredAt} IS NOT NULL`,
    ),
    check('orders_notes_customer_ck', sql`char_length(${t.notesCustomer}) <= 500`),
    check(
      'orders_age_attestation_version_ck',
      sql`char_length(${t.ageAttestationVersion}) BETWEEN 1 AND 40`,
    ),
    check(
      'orders_age_attestation_ck',
      sql`NOT ${t.requiresAgeCheck} OR (${t.ageAttestedAt} IS NOT NULL AND ${t.ageAttestationVersion} IS NOT NULL)`,
    ),
    check(
      'orders_age_attestation_pair_ck',
      sql`(${t.ageAttestedAt} IS NULL) = (${t.ageAttestationVersion} IS NULL)`,
    ),
    // Q-ADM-3 (also the customer_id FK index)
    index('orders_customer_placed_idx')
      .on(t.customerId, t.placedAt.desc(), t.id.desc())
      .where(sql`${t.customerId} IS NOT NULL`),
    // Q-ORD-R
    index('orders_review_open_idx')
      .on(t.reviewRequiredAt)
      .where(sql`${t.reviewRequiredAt} IS NOT NULL AND ${t.reviewResolvedAt} IS NULL`),
    index('orders_cart_idx')
      .on(t.cartId)
      .where(sql`${t.cartId} IS NOT NULL`),
    index('orders_locale_idx').on(t.locale),
  ],
);

/** Immutable price snapshot lines. Personal data: gift_message. */
export const orderLines = pgTable(
  'order_lines',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    type: text().notNull(),
    productId: uuid('product_id'),
    variantId: uuid('variant_id'),
    packagingOptionId: uuid('packaging_option_id'),
    nameSnapshot: text('name_snapshot').notNull(),
    skuSnapshot: text('sku_snapshot').notNull(),
    unitPriceMinor: moneyMinor('unit_price_minor').notNull(),
    quantity: integer().notNull(),
    lineDiscountMinor: moneyMinor('line_discount_minor').notNull().default(0),
    taxMinor: moneyMinor('tax_minor').notNull().default(0),
    lineTotalMinor: bigint('line_total_minor', { mode: 'number' }).generatedAlwaysAs(
      sql`unit_price_minor * quantity - line_discount_minor`,
    ),
    giftMessage: text('gift_message'),
    position: integer().notNull().default(0),
    ageRestricted: boolean('age_restricted').notNull().default(false),
  },
  (t) => [
    foreignKey({
      name: 'order_lines_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'order_lines_product_id_fk',
      columns: [t.productId],
      foreignColumns: [products.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'order_lines_variant_id_fk',
      columns: [t.variantId],
      foreignColumns: [productVariants.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'order_lines_packaging_option_id_fk',
      columns: [t.packagingOptionId],
      foreignColumns: [packagingOptions.id],
    }).onDelete('set null'),
    check('order_lines_type_ck', sql`${t.type} IN ('variant','custom_box','gift_box')`),
    check('order_lines_name_ck', sql`char_length(${t.nameSnapshot}) <= 200`),
    check('order_lines_sku_ck', sql`char_length(${t.skuSnapshot}) <= 40`),
    check('order_lines_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 100`),
    check(
      'order_lines_discount_ck',
      sql`${t.lineDiscountMinor} <= ${t.unitPriceMinor} * ${t.quantity}`,
    ),
    check('order_lines_gift_message_ck', sql`char_length(${t.giftMessage}) <= 200`),
    // Q-ADM-8
    index('order_lines_order_idx').on(t.orderId, t.position),
    // Q-ANA-3 (also the product_id FK index)
    index('order_lines_product_idx')
      .on(t.productId, t.orderId)
      .where(sql`${t.productId} IS NOT NULL`),
    index('order_lines_variant_idx')
      .on(t.variantId)
      .where(sql`${t.variantId} IS NOT NULL`),
    index('order_lines_packaging_idx')
      .on(t.packagingOptionId)
      .where(sql`${t.packagingOptionId} IS NOT NULL`),
  ],
);

export const orderLineChildren = pgTable(
  'order_line_children',
  {
    id: id(),
    orderLineId: uuid('order_line_id').notNull(),
    variantId: uuid('variant_id'),
    nameSnapshot: text('name_snapshot').notNull(),
    skuSnapshot: text('sku_snapshot').notNull(),
    unitPriceMinor: moneyMinor('unit_price_minor').notNull(),
    quantity: integer().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'order_line_children_order_line_id_fk',
      columns: [t.orderLineId],
      foreignColumns: [orderLines.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'order_line_children_variant_id_fk',
      columns: [t.variantId],
      foreignColumns: [productVariants.id],
    }).onDelete('set null'),
    check('order_line_children_name_ck', sql`char_length(${t.nameSnapshot}) <= 200`),
    check('order_line_children_sku_ck', sql`char_length(${t.skuSnapshot}) <= 40`),
    check('order_line_children_quantity_ck', sql`${t.quantity} BETWEEN 1 AND 100`),
    index('order_line_children_line_idx').on(t.orderLineId),
    index('order_line_children_variant_idx')
      .on(t.variantId)
      .where(sql`${t.variantId} IS NOT NULL`),
  ],
);

/** Delivery address snapshot. Columns are nullable only for anonymisation (trigger enforced). */
export const orderAddresses = pgTable(
  'order_addresses',
  {
    orderId: uuid('order_id').primaryKey(),
    recipientName: text('recipient_name'),
    phone: text(),
    city: text(),
    district: text(),
    streetLine: text('street_line'),
    building: text(),
    apartment: text(),
    notes: text(),
  },
  (t) => [
    foreignKey({
      name: 'order_addresses_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    check('order_addresses_recipient_name_ck', sql`char_length(${t.recipientName}) <= 120`),
    check('order_addresses_street_line_ck', sql`char_length(${t.streetLine}) <= 200`),
    check('order_addresses_notes_ck', sql`char_length(${t.notes}) <= 300`),
  ],
);

export const shipments = pgTable(
  'shipments',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    deliveryMethodId: uuid('delivery_method_id'),
    deliveryZoneId: uuid('delivery_zone_id'),
    methodCode: text('method_code').notNull(),
    methodName: text('method_name').notNull(),
    zoneName: text('zone_name'),
    type: text().notNull(),
    priceMinor: moneyMinor('price_minor').notNull(),
    pickupPointName: text('pickup_point_name'),
    pickupPointAddress: text('pickup_point_address'),
    trackingNote: text('tracking_note'),
    status: text().notNull().default('not_started'),
    preparingAt: tstz('preparing_at'),
    outForDeliveryAt: tstz('out_for_delivery_at'),
    deliveredAt: tstz('delivered_at'),
    readyAt: tstz('ready_at'),
    ageCheckedAt: tstz('age_checked_at'),
    ageCheckedByStaffId: uuid('age_checked_by_staff_id'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'shipments_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'shipments_delivery_method_id_fk',
      columns: [t.deliveryMethodId],
      foreignColumns: [deliveryMethods.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'shipments_delivery_zone_id_fk',
      columns: [t.deliveryZoneId],
      foreignColumns: [deliveryZones.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'shipments_age_checked_by_staff_id_fk',
      columns: [t.ageCheckedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('restrict'),
    unique('shipments_order_id_uq').on(t.orderId),
    check('shipments_type_ck', sql`${t.type} IN ('courier','pickup')`),
    check(
      'shipments_status_ck',
      sql`${t.status} IN ('not_started','preparing','out_for_delivery','delivered','failed_attempt','returned','ready_for_pickup')`,
    ),
    check('shipments_pickup_ck', sql`(${t.type} = 'pickup') = (${t.pickupPointName} IS NOT NULL)`),
    check('shipments_tracking_note_ck', sql`char_length(${t.trackingNote}) <= 500`),
    check(
      'shipments_age_check_pair_ck',
      sql`(${t.ageCheckedAt} IS NULL) = (${t.ageCheckedByStaffId} IS NULL)`,
    ),
    index('shipments_method_idx').on(t.deliveryMethodId),
    index('shipments_zone_idx').on(t.deliveryZoneId),
    index('shipments_age_checked_by_idx')
      .on(t.ageCheckedByStaffId)
      .where(sql`${t.ageCheckedByStaffId} IS NOT NULL`),
  ],
);

/** Append-only status history (schema.md sections 3 and 12). */
export const orderStatusEvents = pgTable(
  'order_status_events',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    kind: text().notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    reason: text(),
    customerVisible: boolean('customer_visible').notNull().default(true),
    at: tstz('at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'order_status_events_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    check('order_status_events_kind_ck', sql`${t.kind} IN ('order','payment','delivery')`),
    check(
      'order_status_events_actor_type_ck',
      sql`${t.actorType} IN ('customer','staff','system','provider')`,
    ),
    check('order_status_events_reason_ck', sql`char_length(${t.reason}) <= 300`),
    // Q-ADM-8
    index('order_status_events_order_idx').on(t.orderId, t.at, t.id),
  ],
);

/** Internal staff notes on an order (schema.md section 12). Append-only; never exposed to customers. */
export const orderNotes = pgTable(
  'order_notes',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    staffUserId: uuid('staff_user_id').notNull(),
    text: text().notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'order_notes_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'order_notes_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('restrict'),
    check('order_notes_text_ck', sql`char_length(${t.text}) BETWEEN 1 AND 2000`),
    // Q-ADM-8
    index('order_notes_order_idx').on(t.orderId, t.createdAt),
  ],
);

/** Guest order access (G-4). Only the SHA-256 of the cookie token is stored. */
export const orderAccessTokens = pgTable(
  'order_access_tokens',
  {
    id: id(),
    orderId: uuid('order_id').notNull(),
    tokenHash: bytea('token_hash').notNull(),
    origin: text().notNull(),
    expiresAt: tstz('expires_at').notNull(),
    revokedAt: tstz('revoked_at'),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'order_access_tokens_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    // Q-AUTH-7
    unique('order_access_tokens_token_hash_uq').on(t.tokenHash),
    check('order_access_tokens_token_hash_ck', sql`octet_length(${t.tokenHash}) = 32`),
    check('order_access_tokens_origin_ck', sql`${t.origin} IN ('checkout','lookup')`),
    index('order_access_tokens_order_idx').on(t.orderId),
    index('order_access_tokens_expires_idx').on(t.expiresAt),
  ],
);
