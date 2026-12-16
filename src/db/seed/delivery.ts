import { eq } from 'drizzle-orm';
import type { Db } from '../driver';
import {
  deliveryMethodTranslations,
  deliveryMethods,
  deliveryRates,
  deliveryZoneAreas,
  deliveryZoneTranslations,
  deliveryZones,
} from '../schema';
import { DEMO_MARKER, assertDemoRow } from './guards';
import type { SeedModule } from './index';

/**
 * Interim delivery default (open-questions.md Q-04): one courier method and one zone "Bakı" priced
 * 0.00 AZN; pickup disabled. Demo data only, never in migrations. Skipped once a `courier` method
 * or the city area exists, so admin edits are never overwritten.
 */
export const deliverySeed: SeedModule = {
  name: 'delivery',
  async run(db: Db) {
    const [method] = await db
      .select({ id: deliveryMethods.id })
      .from(deliveryMethods)
      .where(eq(deliveryMethods.code, 'courier'));
    const [area] = await db
      .select({ id: deliveryZoneAreas.id })
      .from(deliveryZoneAreas)
      .where(eq(deliveryZoneAreas.city, 'Bakı'));
    if (method || area) return;

    const zoneName = `${DEMO_MARKER} Bakı`;
    const methodName = `${DEMO_MARKER} Kuryer`;
    assertDemoRow('delivery_zones', { isDemo: true, azName: zoneName });
    assertDemoRow('delivery_methods', { isDemo: true, azName: methodName });

    const [zone] = await db
      .insert(deliveryZones)
      .values({ isDemo: true })
      .returning({ id: deliveryZones.id });
    await db.insert(deliveryZoneTranslations).values([
      { zoneId: zone!.id, locale: 'az', name: zoneName },
      { zoneId: zone!.id, locale: 'en', name: `${DEMO_MARKER} Baku` },
    ]);
    await db.insert(deliveryZoneAreas).values({ zoneId: zone!.id, city: 'Bakı' });

    const [courier] = await db
      .insert(deliveryMethods)
      .values({ code: 'courier', type: 'courier', isDemo: true })
      .returning({ id: deliveryMethods.id });
    await db.insert(deliveryMethodTranslations).values([
      { methodId: courier!.id, locale: 'az', name: methodName },
      { methodId: courier!.id, locale: 'en', name: `${DEMO_MARKER} Courier` },
    ]);
    await db
      .insert(deliveryRates)
      .values({ methodId: courier!.id, zoneId: zone!.id, priceMinor: 0 });
  },
};
