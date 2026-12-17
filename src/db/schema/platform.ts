import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  customType,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { staffUsers } from './identity';
import { orders } from './orders';

/** bytea <-> Buffer (node-postgres) / Uint8Array (PGlite). */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Supported locales. Only `az` is populated at launch (schema.md section 1). */
export const locales = pgTable(
  'locales',
  {
    code: text().primaryKey(),
    isDefault: boolean().notNull(),
    isEnabled: boolean().notNull(),
    createdAt: tstz('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('locales_code_ck', sql`${t.code} ~ '^[a-z]{2}$'`),
    uniqueIndex('locales_default_uq')
      .on(sql`(true)`)
      .where(sql`${t.isDefault}`),
  ],
);

/** Admin-editable store settings (key/value jsonb). Never holds secrets. Owner: platform. */
export const storeSettings = pgTable(
  'store_settings',
  {
    key: text().primaryKey(),
    value: jsonb().notNull(),
    updatedByStaffId: uuid('updated_by_staff_id'),
    version: integer().notNull().default(1),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('store_settings_key_ck', sql`${t.key} ~ '^[a-z][a-z0-9_.]{1,80}$'`),
    check('store_settings_value_ck', sql`jsonb_typeof(${t.value}) <> 'null'`),
    foreignKey({
      name: 'store_settings_updated_by_staff_id_fk',
      columns: [t.updatedByStaffId],
      foreignColumns: [staffUsers.id],
    }).onDelete('set null'),
  ],
);

/** Human-readable number counters (e.g. `order:2026`). Owner: platform. */
export const numberSequences = pgTable(
  'number_sequences',
  {
    scope: text().primaryKey(),
    lastValue: bigint('last_value', { mode: 'number' }).notNull(),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [check('number_sequences_last_value_ck', sql`${t.lastValue} >= 0`)],
);

/** Idempotent-request replay store, written in the same transaction as the business write. */
export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    scope: text().notNull(),
    key: uuid().notNull(),
    endpoint: text().notNull(),
    requestHash: bytea('request_hash').notNull(),
    responseStatus: smallint('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
  },
  (t) => [
    unique('idempotency_records_scope_key_uq').on(t.scope, t.key),
    check('idempotency_records_request_hash_ck', sql`octet_length(${t.requestHash}) = 32`),
    check('idempotency_records_expires_ck', sql`${t.expiresAt} > ${t.createdAt}`),
    index('idempotency_records_expires_idx').on(t.expiresAt),
  ],
);

/** Fixed-window rate-limit counters. UNLOGGED (set in a custom migration). */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text().notNull(),
    windowStart: tstz('window_start').notNull(),
    count: integer().notNull(),
  },
  (t) => [
    primaryKey({ name: 'rate_limits_pk', columns: [t.key, t.windowStart] }),
    check('rate_limits_count_ck', sql`${t.count} >= 0`),
    index('rate_limits_window_idx').on(t.windowStart),
  ],
);

/**
 * Transactional email queue (S7.7, MG-202). `dedupe_key` makes enqueueing idempotent
 * (e.g. `order_shipped:<orderId>`). `to_email` is PII: nullable so the erasure path can clear it
 * once the row is no longer pending. `last_error_code` holds a short code, never message text.
 */
export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    template: text().notNull(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    toEmail: text('to_email'),
    locale: text()
      .notNull()
      .references(() => locales.code),
    dedupeKey: text('dedupe_key').notNull(),
    status: text().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    nextAttemptAt: tstz('next_attempt_at').notNull().defaultNow(),
    lastErrorCode: text('last_error_code'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    sentAt: tstz('sent_at'),
  },
  (t) => [
    unique('email_outbox_dedupe_key_uq').on(t.dedupeKey),
    check(
      'email_outbox_template_ck',
      sql`${t.template} IN ('order_received','payment_confirmed','payment_failed','order_shipped','order_delivered','order_cancelled','order_refunded')`,
    ),
    check('email_outbox_status_ck', sql`${t.status} IN ('pending','sent','failed')`),
    check(
      'email_outbox_to_email_ck',
      sql`${t.toEmail} IS NULL OR char_length(${t.toEmail}) <= 254`,
    ),
    check(
      'email_outbox_pending_to_email_ck',
      sql`${t.status} <> 'pending' OR ${t.toEmail} IS NOT NULL`,
    ),
    check('email_outbox_attempts_ck', sql`${t.attempts} >= 0`),
    check(
      'email_outbox_last_error_code_ck',
      sql`${t.lastErrorCode} IS NULL OR char_length(${t.lastErrorCode}) BETWEEN 1 AND 60`,
    ),
    index('email_outbox_pending_idx')
      .on(t.status, t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);
