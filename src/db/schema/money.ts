import { customType } from 'drizzle-orm/pg-core';

/**
 * Domain `money_minor` (bigint qepik, 0 .. 10^12) created in migration 0000.
 * Read back with Number(): safe below 2^53 because of the domain cap.
 */
export const moneyMinor = customType<{ data: number; driverData: string | number }>({
  dataType: () => 'money_minor',
  fromDriver: (value) => Number(value),
  toDriver: (value) => value,
});
