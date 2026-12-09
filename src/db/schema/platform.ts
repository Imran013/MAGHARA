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
