import 'server-only';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import {
  deliveryMethodTranslations,
  deliveryMethods,
  deliveryRates,
  deliveryZoneAreas,
  deliveryZoneTranslations,
  deliveryZones,
  pickupPointTranslations,
  pickupPoints,
} from '@/db/schema';
import type {
  MethodCreateBody,
  MethodPatchBody,
  PickupPointCreateBody,
  PickupPointPatchBody,
  RateCreateBody,
  RatePatchBody,
  ZoneCreateBody,
  ZonePatchBody,
} from '@/contracts/delivery';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { AppError, lowerAz, pgViolation } from '../shared';

export interface DeliveryWriter {
  readonly meta: AuditRequestMeta;
  readonly staff: StaffPrincipal;
}

const LOCALE_KEYS = ['az', 'en'] as const;

const notFound = () => new AppError('not-found', 'Not found.');
const conflict = (detail: string) => new AppError('conflict', detail);
const fieldError = (pointer: string, code: string) =>
  new AppError('validation', 'Request validation failed.', [
    { pointer, code, message: 'Dəyər düzgün deyil.' },
  ]);

/** Unique violations become 409; a missing (or wrong-type) referenced row becomes 422. */
async function mapped<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const v = pgViolation(error);
    if (v?.code === '23505') throw conflict('A record with these values already exists.');
    // LES-026: RESTRICT is 23001 on PGlite, 23503 on PostgreSQL.
    if (v?.code === '23503' || v?.code === '23001') {
      const name = `${v.constraint ?? ''} ${v.message}`;
      if (name.includes('delivery_rates_method_id_fk')) {
        throw fieldError('/body/methodId', 'not-found');
      }
      if (name.includes('delivery_rates_zone_id_fk')) throw fieldError('/body/zoneId', 'not-found');
      if (name.includes('pickup_points_method_fk')) {
        throw fieldError('/body/methodId', 'not-a-pickup-method');
      }
      throw conflict('The record is in use.');
    }
    throw error;
  }
}

async function audit(
  tx: Db,
  w: DeliveryWriter,
  entity: 'delivery_zone' | 'delivery_method' | 'delivery_rate' | 'pickup_point',
  verb: 'create' | 'update' | 'delete',
  id: string,
  before: object | null,
  after: object | null,
): Promise<void> {
  await writeAudit(tx, {
    actor: { type: 'staff', id: w.staff.userId },
    permission: 'delivery.write',
    action: `delivery.${entity.replace('delivery_', '')}.${verb}`,
    entityType: entity,
    entityId: id,
    before,
    after,
    request: w.meta,
  });
}

/** `az` and `en` of one translated entity; `null` when a locale has no row. */
function byLocale<R extends { locale: string }, T>(rows: readonly R[], map: (r: R) => T) {
  const of = (locale: string) => {
    const row = rows.find((r) => r.locale === locale);
    return row ? map(row) : null;
  };
  return { az: of('az'), en: of('en') };
}

const iso = (d: Date) => d.toISOString();

/** `If-Match` against the row-locked current row. */
function assertVersion(row: { version: number } | undefined, version: number): void {
  if (!row) throw notFound();
  if (row.version !== version) {
    throw new AppError('version-mismatch', 'The record was changed by someone else.');
  }
}

// ---- Zones ------------------------------------------------------------------------------------

async function zoneDtos(db: Db, id?: string) {
  const rows = await db
    .select()
    .from(deliveryZones)
    .where(id ? eq(deliveryZones.id, id) : undefined)
    .orderBy(asc(deliveryZones.position), asc(deliveryZones.id));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const texts = await db
    .select()
    .from(deliveryZoneTranslations)
    .where(inArray(deliveryZoneTranslations.zoneId, ids));
  const areas = await db
    .select()
    .from(deliveryZoneAreas)
    .where(inArray(deliveryZoneAreas.zoneId, ids))
    .orderBy(asc(deliveryZoneAreas.city), asc(deliveryZoneAreas.district));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    position: r.position,
    translations: byLocale(
      texts.filter((t) => t.zoneId === r.id),
      (t) => ({ name: t.name }),
    ),
    areas: areas
      .filter((a) => a.zoneId === r.id)
      .map((a) => ({ city: a.city, district: a.district })),
    version: r.version,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  }));
}

export const listZones = (db: Db) => zoneDtos(db);
export async function getZone(db: Db, id: string) {
  const [dto] = await zoneDtos(db, id);
  if (!dto) throw notFound();
  return dto;
}

/** Areas are unique ignoring case (the quote matches that way), within a body and across zones. */
async function replaceAreas(tx: Db, zoneId: string, areas: ZoneCreateBody['areas']) {
  const key = (a: { city: string; district?: string | null | undefined }) =>
    `${lowerAz(a.city)}\n${a.district ? lowerAz(a.district) : ''}`;
  const others = await tx
    .select({ city: deliveryZoneAreas.city, district: deliveryZoneAreas.district })
    .from(deliveryZoneAreas)
    .where(ne(deliveryZoneAreas.zoneId, zoneId));
  const seen = new Set(others.map(key));
  for (const [i, area] of areas.entries()) {
    if (seen.has(key(area))) {
      throw new AppError('conflict', 'The area already belongs to a zone.', [
        { pointer: `/body/areas/${i}`, code: 'duplicate', message: 'Ərazi artıq istifadə olunur.' },
      ]);
    }
    seen.add(key(area));
  }
  await tx.delete(deliveryZoneAreas).where(eq(deliveryZoneAreas.zoneId, zoneId));
  if (areas.length > 0) {
    await tx
      .insert(deliveryZoneAreas)
      .values(areas.map((a) => ({ zoneId, city: a.city, district: a.district ?? null })));
  }
}

async function replaceZoneTexts(
  tx: Db,
  zoneId: string,
  translations: NonNullable<ZonePatchBody['translations']>,
) {
  const t = deliveryZoneTranslations;
  for (const locale of LOCALE_KEYS) {
    const value = translations[locale];
    if (value === undefined) continue;
    if (value === null) {
      await tx.delete(t).where(and(eq(t.zoneId, zoneId), eq(t.locale, locale)));
      continue;
    }
    await tx
      .insert(t)
      .values({ zoneId, locale, name: value.name })
      .onConflictDoUpdate({ target: [t.zoneId, t.locale], set: { name: value.name } });
  }
}

export const createZone = (db: Db, w: DeliveryWriter, body: ZoneCreateBody) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(deliveryZones)
        .values({ status: body.status, position: body.position })
        .returning({ id: deliveryZones.id });
      const id = row!.id;
      await replaceZoneTexts(tx, id, body.translations);
      await replaceAreas(tx, id, body.areas);
      const after = await getZone(tx, id);
      await audit(tx, w, 'delivery_zone', 'create', id, null, after);
      return after;
    }),
  );

const lockZone = async (tx: Db, id: string, version: number) => {
  const [row] = await tx
    .select({ version: deliveryZones.version })
    .from(deliveryZones)
    .where(eq(deliveryZones.id, id))
    .for('update');
  assertVersion(row, version);
  return getZone(tx, id);
};

export const updateZone = (
  db: Db,
  w: DeliveryWriter,
  id: string,
  version: number,
  body: ZonePatchBody,
) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockZone(tx, id, version);
      // Always touches the row, so a change of only areas or names bumps the version too.
      await tx
        .update(deliveryZones)
        .set({ status: body.status, position: body.position, updatedAt: new Date() })
        .where(eq(deliveryZones.id, id));
      if (body.translations) await replaceZoneTexts(tx, id, body.translations);
      if (body.areas) await replaceAreas(tx, id, body.areas);
      const after = await getZone(tx, id);
      await audit(tx, w, 'delivery_zone', 'update', id, before, after);
      return after;
    }),
  );

export const deleteZone = (db: Db, w: DeliveryWriter, id: string, version: number) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockZone(tx, id, version);
      await tx.delete(deliveryZones).where(eq(deliveryZones.id, id));
      await audit(tx, w, 'delivery_zone', 'delete', id, before, null);
    }),
  );

// ---- Methods ----------------------------------------------------------------------------------

async function methodDtos(db: Db, id?: string) {
  const rows = await db
    .select()
    .from(deliveryMethods)
    .where(id ? eq(deliveryMethods.id, id) : undefined)
    .orderBy(asc(deliveryMethods.position), asc(deliveryMethods.id));
  if (rows.length === 0) return [];
  const texts = await db
    .select()
    .from(deliveryMethodTranslations)
    .where(
      inArray(
        deliveryMethodTranslations.methodId,
        rows.map((r) => r.id),
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    type: r.type,
    status: r.status,
    position: r.position,
    translations: byLocale(
      texts.filter((t) => t.methodId === r.id),
      (t) => ({ name: t.name, description: t.description, leadTime: t.leadTime }),
    ),
    version: r.version,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  }));
}

export const listMethods = (db: Db) => methodDtos(db);
export async function getMethod(db: Db, id: string) {
  const [dto] = await methodDtos(db, id);
  if (!dto) throw notFound();
  return dto;
}

async function replaceMethodTexts(
  tx: Db,
  methodId: string,
  translations: NonNullable<MethodPatchBody['translations']>,
) {
  const t = deliveryMethodTranslations;
  for (const locale of LOCALE_KEYS) {
    const value = translations[locale];
    if (value === undefined) continue;
    if (value === null) {
      await tx.delete(t).where(and(eq(t.methodId, methodId), eq(t.locale, locale)));
      continue;
    }
    const set = {
      name: value.name,
      description: value.description ?? null,
      leadTime: value.leadTime ?? null,
    };
    await tx
      .insert(t)
      .values({ methodId, locale, ...set })
      .onConflictDoUpdate({ target: [t.methodId, t.locale], set });
  }
}

export const createMethod = (db: Db, w: DeliveryWriter, body: MethodCreateBody) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(deliveryMethods)
        .values({ code: body.code, type: body.type, status: body.status, position: body.position })
        .returning({ id: deliveryMethods.id });
      const id = row!.id;
      await replaceMethodTexts(tx, id, body.translations);
      const after = await getMethod(tx, id);
      await audit(tx, w, 'delivery_method', 'create', id, null, after);
      return after;
    }),
  );

const lockMethod = async (tx: Db, id: string, version: number) => {
  const [row] = await tx
    .select({ version: deliveryMethods.version })
    .from(deliveryMethods)
    .where(eq(deliveryMethods.id, id))
    .for('update');
  assertVersion(row, version);
  return getMethod(tx, id);
};

export const updateMethod = (
  db: Db,
  w: DeliveryWriter,
  id: string,
  version: number,
  body: MethodPatchBody,
) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockMethod(tx, id, version);
      await tx
        .update(deliveryMethods)
        .set({
          code: body.code,
          status: body.status,
          position: body.position,
          updatedAt: new Date(),
        })
        .where(eq(deliveryMethods.id, id));
      if (body.translations) await replaceMethodTexts(tx, id, body.translations);
      const after = await getMethod(tx, id);
      await audit(tx, w, 'delivery_method', 'update', id, before, after);
      return after;
    }),
  );

export const deleteMethod = (db: Db, w: DeliveryWriter, id: string, version: number) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockMethod(tx, id, version);
      await tx.delete(deliveryMethods).where(eq(deliveryMethods.id, id));
      await audit(tx, w, 'delivery_method', 'delete', id, before, null);
    }),
  );

// ---- Rates ------------------------------------------------------------------------------------

const rateDto = (r: typeof deliveryRates.$inferSelect) => ({
  id: r.id,
  methodId: r.methodId,
  zoneId: r.zoneId,
  priceMinor: r.priceMinor,
  freeOverMinor: r.freeOverMinor,
  version: r.version,
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
});

export async function listRates(db: Db) {
  const rows = await db.select().from(deliveryRates).orderBy(asc(deliveryRates.id));
  return rows.map(rateDto);
}
export async function getRate(db: Db, id: string) {
  const [row] = await db.select().from(deliveryRates).where(eq(deliveryRates.id, id));
  if (!row) throw notFound();
  return rateDto(row);
}

export const createRate = (db: Db, w: DeliveryWriter, body: RateCreateBody) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const [row] = await tx.insert(deliveryRates).values(body).returning();
      const after = rateDto(row!);
      await audit(tx, w, 'delivery_rate', 'create', after.id, null, after);
      return after;
    }),
  );

const lockRate = async (tx: Db, id: string, version: number) => {
  const [row] = await tx.select().from(deliveryRates).where(eq(deliveryRates.id, id)).for('update');
  assertVersion(row, version);
  return rateDto(row!);
};

export const updateRate = (
  db: Db,
  w: DeliveryWriter,
  id: string,
  version: number,
  body: RatePatchBody,
) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockRate(tx, id, version);
      const [row] = await tx
        .update(deliveryRates)
        .set({ ...body, updatedAt: new Date() })
        .where(eq(deliveryRates.id, id))
        .returning();
      const after = rateDto(row!);
      await audit(tx, w, 'delivery_rate', 'update', id, before, after);
      return after;
    }),
  );

export const deleteRate = (db: Db, w: DeliveryWriter, id: string, version: number) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await lockRate(tx, id, version);
      await tx.delete(deliveryRates).where(eq(deliveryRates.id, id));
      await audit(tx, w, 'delivery_rate', 'delete', id, before, null);
    }),
  );

// ---- Pickup points (no version column: last write wins) ---------------------------------------

async function pointDtos(db: Db, id?: string) {
  const rows = await db
    .select()
    .from(pickupPoints)
    .where(id ? eq(pickupPoints.id, id) : undefined)
    .orderBy(asc(pickupPoints.position), asc(pickupPoints.id));
  if (rows.length === 0) return [];
  const texts = await db
    .select()
    .from(pickupPointTranslations)
    .where(
      inArray(
        pickupPointTranslations.pickupPointId,
        rows.map((r) => r.id),
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    methodId: r.methodId,
    status: r.status,
    position: r.position,
    translations: byLocale(
      texts.filter((t) => t.pickupPointId === r.id),
      (t) => ({ name: t.name, address: t.address, hours: t.hours }),
    ),
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  }));
}

export const listPickupPoints = (db: Db) => pointDtos(db);
export async function getPickupPoint(db: Db, id: string) {
  const [dto] = await pointDtos(db, id);
  if (!dto) throw notFound();
  return dto;
}

async function replacePointTexts(
  tx: Db,
  pickupPointId: string,
  translations: NonNullable<PickupPointPatchBody['translations']>,
) {
  const t = pickupPointTranslations;
  for (const locale of LOCALE_KEYS) {
    const value = translations[locale];
    if (value === undefined) continue;
    if (value === null) {
      await tx.delete(t).where(and(eq(t.pickupPointId, pickupPointId), eq(t.locale, locale)));
      continue;
    }
    const set = { name: value.name, address: value.address ?? null, hours: value.hours ?? null };
    await tx
      .insert(t)
      .values({ pickupPointId, locale, ...set })
      .onConflictDoUpdate({ target: [t.pickupPointId, t.locale], set });
  }
}

export const createPickupPoint = (db: Db, w: DeliveryWriter, body: PickupPointCreateBody) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(pickupPoints)
        .values({ methodId: body.methodId, status: body.status, position: body.position })
        .returning({ id: pickupPoints.id });
      const id = row!.id;
      await replacePointTexts(tx, id, body.translations);
      const after = await getPickupPoint(tx, id);
      await audit(tx, w, 'pickup_point', 'create', id, null, after);
      return after;
    }),
  );

export const updatePickupPoint = (
  db: Db,
  w: DeliveryWriter,
  id: string,
  body: PickupPointPatchBody,
) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await getPickupPoint(tx, id);
      await tx
        .update(pickupPoints)
        .set({ status: body.status, position: body.position, updatedAt: new Date() })
        .where(eq(pickupPoints.id, id));
      if (body.translations) await replacePointTexts(tx, id, body.translations);
      const after = await getPickupPoint(tx, id);
      await audit(tx, w, 'pickup_point', 'update', id, before, after);
      return after;
    }),
  );

export const deletePickupPoint = (db: Db, w: DeliveryWriter, id: string) =>
  mapped(() =>
    db.transaction(async (tx) => {
      const before = await getPickupPoint(tx, id);
      await tx.delete(pickupPoints).where(eq(pickupPoints.id, id));
      await audit(tx, w, 'pickup_point', 'delete', id, before, null);
    }),
  );
