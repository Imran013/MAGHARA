import { locales, storeSettings } from '../schema';
import type { SeedModule } from './index';

/** Mirrors migration 0002 so a database restored without reference data is repaired. Idempotent. */
export const DEFAULT_SETTINGS: Readonly<Record<string, unknown>> = {
  'store.guest_checkout_enabled': true,
  'stock.reservation_ttl_minutes': 30,
  'cart.max_lines': 50,
  'cart.max_qty_per_line': 20,
  'order.number_prefix': 'MG',
  'order.customer_cancellation_enabled': false,
  'inventory.low_stock_default': 5,
};

export const platformSeed: SeedModule = {
  name: 'platform',
  async run(db) {
    await db
      .insert(locales)
      .values([
        { code: 'az', isDefault: true, isEnabled: true },
        { code: 'en', isDefault: false, isEnabled: true },
      ])
      .onConflictDoNothing();
    await db
      .insert(storeSettings)
      .values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value })))
      .onConflictDoNothing();
  },
};
