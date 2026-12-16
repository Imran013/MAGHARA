import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  deliveryMethodTranslations,
  deliveryMethods,
  deliveryRates,
  deliveryZoneAreas,
  deliveryZones,
  pickupPointTranslations,
  pickupPoints,
} from '@/db/schema';
import type { DeliveryQuoteBody, DeliveryQuoteMethod } from '@/contracts/delivery';
import type { Locale } from '@/contracts/locales';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { lowerAz } from '../shared';

/**
 * The zone of an address: the district's area, else the whole-city area (`district IS NULL`). The
 * chosen zone must be active: an inactive district zone never falls back to the city zone.
 */
export async function zoneOf(
  db: Db,
  address: DeliveryQuoteBody['address'],
): Promise<string | null> {
  const areas = await db
    .select({
      zoneId: deliveryZoneAreas.zoneId,
      city: deliveryZoneAreas.city,
      district: deliveryZoneAreas.district,
      status: deliveryZones.status,
    })
    .from(deliveryZoneAreas)
    .innerJoin(deliveryZones, eq(deliveryZones.id, deliveryZoneAreas.zoneId));
  const inCity = areas.filter((a) => lowerAz(a.city) === lowerAz(address.city));
  const district = address.district === undefined ? null : lowerAz(address.district);
  const match =
    (district === null
      ? undefined
      : inCity.find((a) => a.district !== null && lowerAz(a.district) === district)) ??
    inCity.find((a) => a.district === null);
  return match?.status === 'active' ? match.zoneId : null;
}

/** Active methods with a rate for the address's zone, priced against the server-side subtotal. */
export async function quoteMethods(
  db: Db,
  address: DeliveryQuoteBody['address'],
  subtotalMinor: number,
  locale: Locale,
): Promise<DeliveryQuoteMethod[]> {
  const zoneId = await zoneOf(db, address);
  if (!zoneId) return [];
  const rows = await db
    .select({
      id: deliveryMethods.id,
      code: deliveryMethods.code,
      type: deliveryMethods.type,
      priceMinor: deliveryRates.priceMinor,
      freeOverMinor: deliveryRates.freeOverMinor,
    })
    .from(deliveryRates)
    .innerJoin(deliveryMethods, eq(deliveryMethods.id, deliveryRates.methodId))
    .where(and(eq(deliveryRates.zoneId, zoneId), eq(deliveryMethods.status, 'active')))
    .orderBy(asc(deliveryMethods.position), asc(deliveryMethods.id));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // Sequential: `db` may be a transaction, and one connection runs one query at a time.
  const texts = await db
    .select()
    .from(deliveryMethodTranslations)
    .where(inArray(deliveryMethodTranslations.methodId, ids));
  const points = await db
    .select()
    .from(pickupPoints)
    .where(and(inArray(pickupPoints.methodId, ids), eq(pickupPoints.status, 'active')))
    .orderBy(asc(pickupPoints.position), asc(pickupPoints.id));
  const pointTexts =
    points.length === 0
      ? []
      : await db
          .select()
          .from(pickupPointTranslations)
          .where(
            inArray(
              pickupPointTranslations.pickupPointId,
              points.map((p) => p.id),
            ),
          );

  return rows.flatMap((r): DeliveryQuoteMethod[] => {
    const own = texts.filter((t) => t.methodId === r.id);
    const az = own.find((t) => t.locale === 'az');
    const t = own.find((x) => x.locale === locale);
    const name = t?.name ?? az?.name;
    if (name === undefined) return [];
    const mine = points
      .filter((p) => p.methodId === r.id)
      .flatMap((p) => {
        const all = pointTexts.filter((x) => x.pickupPointId === p.id);
        const base = all.find((x) => x.locale === 'az');
        const here = all.find((x) => x.locale === locale);
        const pointName = here?.name ?? base?.name;
        return pointName === undefined
          ? []
          : [
              {
                id: p.id,
                name: pointName,
                address: here?.address ?? base?.address ?? null,
                hours: here?.hours ?? base?.hours ?? null,
              },
            ];
      });
    // A pickup method with nowhere to collect is not offered.
    if (r.type === 'pickup' && mine.length === 0) return [];
    const free = r.freeOverMinor !== null && subtotalMinor >= r.freeOverMinor;
    return [
      {
        methodId: r.id,
        code: r.code,
        type: r.type as DeliveryQuoteMethod['type'],
        name,
        description: t?.description ?? az?.description ?? null,
        leadTime: t?.leadTime ?? az?.leadTime ?? null,
        price: azn(free ? 0 : r.priceMinor),
        freeOver: r.freeOverMinor === null ? null : azn(r.freeOverMinor),
        pickupPoints: r.type === 'pickup' ? mine : [],
      },
    ];
  });
}
