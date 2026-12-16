import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { DbHandle } from '@/db/driver';
import { locales, storeSettings } from '@/db/schema';
import { DEMO_MARKER, SeedRefusedError, assertDemoRow, runSeeds } from '@/db/seed';
import { DEFAULT_SETTINGS } from '@/db/seed/platform';
import { LOCALES } from '@/contracts/locales';
import { createMigratedDb, sqlRows } from './helpers';

let h: DbHandle;
beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

describe('seed framework', () => {
  it('refuses APP_ENV=production before touching the database', async () => {
    await sqlRows(h, "DELETE FROM store_settings WHERE key = 'cart.max_lines'");
    await expect(runSeeds(h.db, { appEnv: 'production' })).rejects.toBeInstanceOf(SeedRefusedError);
    const rows = await h.db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.key, 'cart.max_lines'));
    expect(rows).toHaveLength(0);
  });

  it('refuses unknown environments', async () => {
    await expect(runSeeds(h.db, { appEnv: 'prod' })).rejects.toBeInstanceOf(SeedRefusedError);
  });

  it('is idempotent and restores missing reference defaults without overwriting edits', async () => {
    await sqlRows(
      h,
      "UPDATE store_settings SET value = '99'::jsonb WHERE key = 'cart.max_qty_per_line'",
    );
    const first = await runSeeds(h.db, { appEnv: 'development' });
    const snapshot = await h.db.select().from(storeSettings).orderBy(storeSettings.key);
    const second = await runSeeds(h.db, { appEnv: 'test' });
    const again = await h.db.select().from(storeSettings).orderBy(storeSettings.key);
    expect(first).toEqual(['platform', 'identity', 'discovery', 'delivery']);
    expect(second).toEqual(first);
    expect(again).toEqual(snapshot);
    // The kill switch `catalog.age_restricted_sales_enabled` is migration-seeded reference data (0008), not a seed default.
    expect(
      snapshot
        .map((r) => r.key)
        .filter((k) => k !== 'catalog.age_restricted_sales_enabled')
        .sort(),
    ).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect(snapshot.find((r) => r.key === 'cart.max_lines')?.value).toBe(50); // restored
    expect(snapshot.find((r) => r.key === 'cart.max_qty_per_line')?.value).toBe(99); // kept
    expect(await h.db.select().from(locales)).toHaveLength(LOCALES.length);
  });

  it('assertDemoRow requires is_demo and the [DEMO] marker', () => {
    expect(() =>
      assertDemoRow('products', { isDemo: true, azName: `${DEMO_MARKER} Qutu` }),
    ).not.toThrow();
    expect(() =>
      assertDemoRow('products', { isDemo: false, azName: `${DEMO_MARKER} Qutu` }),
    ).toThrow(SeedRefusedError);
    expect(() => assertDemoRow('products', { isDemo: true, azName: 'Qutu' })).toThrow(
      SeedRefusedError,
    );
  });
});

describe('locale reference data (MG-075)', () => {
  it('every supported locale exists and is enabled after migrate, az being the default', async () => {
    const rows = await h.db.select().from(locales);
    for (const code of LOCALES) {
      expect(rows.find((r) => r.code === code)?.isEnabled, code).toBe(true);
    }
    expect(rows.filter((r) => r.isDefault).map((r) => r.code)).toEqual(['az']);
  });
});
