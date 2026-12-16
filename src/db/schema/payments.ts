import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { moneyMinor } from './money';
import { orders } from './orders';
import { tstz } from './types';

/** Payment attempts (schema.md section 9; events and refunds arrive in M6). Owner: payments. */
export const payments = pgTable(
  'payments',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    orderId: uuid('order_id').notNull(),
    provider: text().notNull(),
    method: text().notNull(),
    providerRef: text('provider_ref'),
    providerIdempotencyKey: uuid('provider_idempotency_key')
      .notNull()
      .default(sql`uuidv7()`),
    amountMinor: moneyMinor('amount_minor').notNull(),
    currency: char({ length: 3 }).notNull().default('AZN'),
    status: text().notNull().default('initiated'),
    isTest: boolean('is_test').notNull(),
    verifiedAmountMinor: moneyMinor('verified_amount_minor'),
    paidAt: tstz('paid_at'),
    refundedMinor: moneyMinor('refunded_minor').notNull().default(0),
    failureReason: text('failure_reason'),
    lastEventAt: tstz('last_event_at'),
    initiatedAt: tstz('initiated_at').notNull().defaultNow(),
    completedAt: tstz('completed_at'),
    version: integer().notNull().default(1),
    createdAt: tstz('created_at').notNull().defaultNow(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'payments_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    unique('payments_provider_idempotency_key_uq').on(t.providerIdempotencyKey),
    check('payments_provider_ck', sql`${t.provider} ~ '^[a-z][a-z0-9_]{1,30}$'`),
    check('payments_method_ck', sql`${t.method} IN ('online','cash_on_delivery')`),
    check('payments_amount_ck', sql`${t.amountMinor} > 0`),
    check('payments_currency_ck', sql`${t.currency} = 'AZN'`),
    check(
      'payments_status_ck',
      sql`${t.status} IN ('initiated','pending','paid','failed','cancelled','expired','partially_refunded','refunded','failed_verification')`,
    ),
    check('payments_sandbox_is_test_ck', sql`${t.provider} <> 'sandbox' OR ${t.isTest}`),
    check('payments_refunded_le_amount_ck', sql`${t.refundedMinor} <= ${t.amountMinor}`),
    check('payments_failure_reason_ck', sql`char_length(${t.failureReason}) <= 300`),
    // COALESCE: a NULL verified amount must not slip through a CHECK that evaluates to unknown.
    check(
      'payments_paid_requires_verification_ck',
      sql`${t.status} NOT IN ('paid','partially_refunded','refunded') OR (${t.paidAt} IS NOT NULL AND COALESCE(${t.verifiedAmountMinor} = ${t.amountMinor}, false))`,
    ),
    check(
      'payments_partially_refunded_ck',
      sql`${t.status} <> 'partially_refunded' OR (${t.refundedMinor} > 0 AND ${t.refundedMinor} < ${t.amountMinor})`,
    ),
    check(
      'payments_refunded_ck',
      sql`${t.status} <> 'refunded' OR ${t.refundedMinor} = ${t.amountMinor}`,
    ),
    // Q-CHK-6
    uniqueIndex('payments_provider_ref_uq')
      .on(t.provider, t.providerRef)
      .where(sql`${t.providerRef} IS NOT NULL`),
    uniqueIndex('payments_one_open_per_order_uq')
      .on(t.orderId)
      .where(sql`${t.status} IN ('initiated','pending')`),
    index('payments_pending_idx')
      .on(t.initiatedAt)
      .where(sql`${t.status} IN ('initiated','pending')`),
    // Q-ADM-8
    index('payments_order_idx').on(t.orderId, t.initiatedAt.desc()),
  ],
);
