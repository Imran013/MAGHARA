import { customType, timestamp } from 'drizzle-orm/pg-core';

/** bytea <-> Buffer (node-postgres) / Uint8Array (PGlite). */
export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
});

/** Case-insensitive text (extension citext, migration 0000). */
export const citext = customType<{ data: string; driverData: string }>({
  dataType: () => 'citext',
});

/** timestamptz, JS Date. */
export const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
