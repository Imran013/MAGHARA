import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { staffUsers } from './identity';
import { moneyMinor } from './money';
import { orders } from './orders';
import { tstz } from './types';

/** Payment attempts (schema.md section 9). Owner: payments. */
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
    // No upper bound here: a pending refund may reserve the whole remainder (payments_refunded_le_amount_ck).
    check(
      'payments_partially_refunded_ck',
      sql`${t.status} <> 'partially_refunded' OR ${t.refundedMinor} > 0`,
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

/**
 * Webhook / status-query inbox (schema.md section 9, M6). Mostly append-only: a custom-SQL trigger
 * allows updating only processed_at, outcome, attempts, last_error. No card data or signatures in
 * payload_redacted. Owner: payments.
 */
export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    paymentId: uuid('payment_id'),
    provider: text().notNull(),
    providerEventId: text('provider_event_id').notNull(),
    type: text().notNull(),
    amountMinor: moneyMinor('amount_minor'),
    currency: char({ length: 3 }),
    occurredAt: tstz('occurred_at'),
    payloadRedacted: jsonb('payload_redacted').notNull(),
    receivedAt: tstz('received_at').notNull().defaultNow(),
    processedAt: tstz('processed_at'),
    outcome: text(),
    attempts: integer().notNull().default(0),
    lastError: text('last_error'),
  },
  (t) => [
    foreignKey({
      name: 'payment_events_payment_id_fk',
      columns: [t.paymentId],
      foreignColumns: [payments.id],
    }).onDelete('restrict'),
    // Q-CHK-4: the webhook idempotency guard.
    unique('payment_events_provider_event_uq').on(t.provider, t.providerEventId),
    check(
      'payment_events_provider_event_id_ck',
      sql`char_length(${t.providerEventId}) BETWEEN 1 AND 200`,
    ),
    check(
      'payment_events_type_ck',
      sql`${t.type} IN ('authorized','paid','failed','cancelled','refunded','status_query')`,
    ),
    check('payment_events_payload_ck', sql`octet_length(${t.payloadRedacted}::text) <= 65536`),
    check(
      'payment_events_outcome_ck',
      sql`${t.outcome} IN ('applied','duplicate_state','stale','amount_mismatch','unknown_payment','late_success','error')`,
    ),
    check('payment_events_processed_ck', sql`(${t.processedAt} IS NULL) = (${t.outcome} IS NULL)`),
    check('payment_events_attempts_ck', sql`${t.attempts} >= 0`),
    // Q-CHK-5
    index('payment_events_unprocessed_idx')
      .on(t.receivedAt)
      .where(sql`${t.processedAt} IS NULL`),
    index('payment_events_payment_idx').on(t.paymentId, t.receivedAt),
  ],
);

/** Refunds (schema.md section 9, M6). Capacity is reserved on payments.refunded_minor. Owner: payments. */
export const refunds = pgTable(
  'refunds',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    paymentId: uuid('payment_id').notNull(),
    orderId: uuid('order_id').notNull(),
    amountMinor: moneyMinor('amount_minor').notNull(),
    reason: text().notNull(),
    mode: text().notNull(),
    status: text().notNull().default('pending'),
    staffUserId: uuid('staff_user_id').notNull(),
    providerRef: text('provider_ref'),
    idempotencyKey: uuid('idempotency_key').notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
    completedAt: tstz('completed_at'),
  },
  (t) => [
    foreignKey({
      name: 'refunds_payment_id_fk',
      columns: [t.paymentId],
      foreignColumns: [payments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'refunds_order_id_fk',
      columns: [t.orderId],
      foreignColumns: [orders.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'refunds_staff_user_id_fk',
      columns: [t.staffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete('restrict'),
    unique('refunds_idempotency_key_uq').on(t.idempotencyKey),
    check('refunds_amount_ck', sql`${t.amountMinor} > 0`),
    check('refunds_reason_ck', sql`char_length(${t.reason}) <= 300`),
    check('refunds_mode_ck', sql`${t.mode} IN ('provider','manual')`),
    check('refunds_status_ck', sql`${t.status} IN ('pending','succeeded','failed')`),
    // Q-ADM-8 and the order FK
    index('refunds_payment_idx').on(t.paymentId),
    index('refunds_order_idx').on(t.orderId),
  ],
);
