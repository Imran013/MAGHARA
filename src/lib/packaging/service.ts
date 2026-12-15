import 'server-only';
import { and, asc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  inventoryItems,
  packagingMedia,
  packagingOptionTranslations,
  packagingOptions,
} from '@/db/schema';
import type { Locale } from '@/contracts/locales';
import { writeAudit } from '@/server/audit';
import { inUse } from '@/server/catalog/shared';
import type { Db, StaffPrincipal } from '@/server/context';
import { AppError, escapeLike, pgViolation } from '@/server/shared';
import type { AuthRequest } from '@/server/staff';
import type {
  PackagingCreateBody,
  PackagingDto,
  PackagingListQuery,
  PackagingPatchBody,
  PackagingStatus,
  PackagingTranslationDto,
} from './contract';

const notFound = () => new AppError('not-found', 'Not found.');
const stale = () =>
  new AppError('version-mismatch', 'The packaging option was changed by someone else.');
const fieldError = (pointer: string, code: string, detail: string, message: string) =>
  new AppError('validation', detail, [{ pointer, code, message }]);

const builderNeedsActive = () =>
  fieldError(
    '/body/builderVisible',
    'requires-active',
    'Only an active packaging option can be visible in the builder.',
    'Yalnız aktiv qablaşdırma konstruktorda görünə bilər.',
  );
const mediaMissing = (pointer: string) =>
  fieldError(pointer, 'media-not-found', 'Media asset not found.', 'Media tapılmadı.');

type Row = typeof packagingOptions.$inferSelect;
type TrRow = typeof packagingOptionTranslations.$inferSelect;

const iso = (d: Date) => d.toISOString();
const toTr = (t: TrRow | undefined): PackagingTranslationDto | null =>
  t ? { name: t.name, description: t.description } : null;

async function buildDtos(db: Db, rows: readonly Row[]): Promise<PackagingDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [trs, media, stock] = await Promise.all([
    db
      .select()
      .from(packagingOptionTranslations)
      .where(inArray(packagingOptionTranslations.packagingOptionId, ids)),
    db
      .select()
      .from(packagingMedia)
      .where(inArray(packagingMedia.packagingOptionId, ids))
      .orderBy(asc(packagingMedia.position), asc(packagingMedia.mediaId)),
    db
      .select({
        packagingOptionId: inventoryItems.packagingOptionId,
        itemId: inventoryItems.id,
        onHand: inventoryItems.onHand,
        reserved: inventoryItems.reserved,
        available: sql<number>`${inventoryItems.available}`,
      })
      .from(inventoryItems)
      .where(inArray(inventoryItems.packagingOptionId, ids)),
  ]);
  return rows.map((r): PackagingDto => {
    const mine = trs.filter((t) => t.packagingOptionId === r.id);
    const s = stock.find((x) => x.packagingOptionId === r.id);
    return {
      id: r.id,
      sku: r.sku,
      capacitySlots: r.capacitySlots,
      priceMinor: r.priceMinor,
      status: r.status as PackagingStatus,
      builderVisible: r.builderVisible,
      position: r.position,
      primaryMediaId: r.primaryMediaId,
      mediaIds: media.filter((m) => m.packagingOptionId === r.id).map((m) => m.mediaId),
      translations: {
        az: toTr(mine.find((t) => t.locale === 'az')),
        en: toTr(mine.find((t) => t.locale === 'en')),
      },
      stock: s
        ? { itemId: s.itemId, onHand: s.onHand, reserved: s.reserved, available: s.available }
        : null,
      version: r.version,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    };
  });
}

/** All packaging options (a small set, no pagination) in display order; optional `q` and `status`. */
export async function listPackaging(
  db: Db,
  query: PackagingListQuery = {},
): Promise<PackagingDto[]> {
  const conds = [];
  if (query.status !== undefined) conds.push(eq(packagingOptions.status, query.status));
  if (query.q !== undefined) {
    const like = `%${escapeLike(query.q)}%`;
    conds.push(
      or(
        ilike(packagingOptions.sku, like),
        sql`EXISTS (SELECT 1 FROM ${packagingOptionTranslations} t WHERE t.packaging_option_id = ${packagingOptions.id} AND t.name ILIKE ${like})`,
      ),
    );
  }
  const rows = await db
    .select()
    .from(packagingOptions)
    .where(and(...conds))
    .orderBy(asc(packagingOptions.position), asc(packagingOptions.id));
  return buildDtos(db, rows);
}

export async function getPackaging(db: Db, id: string): Promise<PackagingDto | null> {
  const rows = await db.select().from(packagingOptions).where(eq(packagingOptions.id, id));
  return (await buildDtos(db, rows))[0] ?? null;
}

/** Maps this slice's DB constraints to domain errors. */
function mapConstraint(error: unknown): AppError | undefined {
  const v = pgViolation(error);
  if (!v) return undefined;
  if (v.code === '23505' && v.constraint === 'packaging_options_sku_uq') {
    return new AppError('conflict', 'This SKU is already in use.', [
      { pointer: '/body/sku', code: 'sku-taken', message: 'Bu SKU artıq istifadə olunur.' },
    ]);
  }
  if (v.code === '23514' && v.constraint === 'packaging_options_builder_visible_ck') {
    return builderNeedsActive();
  }
  if (v.code === '23503') {
    if (v.constraint === 'packaging_options_primary_media_id_fk') {
      return mediaMissing('/body/primaryMediaId');
    }
    if (v.constraint === 'packaging_media_media_id_fk') return mediaMissing('/body/mediaIds');
  }
  return undefined;
}

const snapshot = (r: Row, mediaIds: readonly string[], trs: readonly TrRow[]) => ({
  sku: r.sku,
  capacitySlots: r.capacitySlots,
  priceMinor: r.priceMinor,
  status: r.status,
  builderVisible: r.builderVisible,
  position: r.position,
  primaryMediaId: r.primaryMediaId,
  mediaIds,
  translations: Object.fromEntries(
    trs.map((t) => [t.locale, { name: t.name, description: t.description }]),
  ),
});

async function readParts(tx: Db, id: string) {
  const [trs, media] = await Promise.all([
    tx
      .select()
      .from(packagingOptionTranslations)
      .where(eq(packagingOptionTranslations.packagingOptionId, id)),
    tx
      .select({ mediaId: packagingMedia.mediaId })
      .from(packagingMedia)
      .where(eq(packagingMedia.packagingOptionId, id))
      .orderBy(asc(packagingMedia.position), asc(packagingMedia.mediaId)),
  ]);
  return { trs, mediaIds: media.map((m) => m.mediaId) };
}

async function setMedia(tx: Db, id: string, mediaIds: readonly string[]): Promise<void> {
  await tx.delete(packagingMedia).where(eq(packagingMedia.packagingOptionId, id));
  if (mediaIds.length > 0) {
    await tx
      .insert(packagingMedia)
      .values(mediaIds.map((mediaId, position) => ({ packagingOptionId: id, mediaId, position })));
  }
}

async function writeLocale(
  tx: Db,
  id: string,
  locale: Locale,
  existing: TrRow | undefined,
  t: { name?: string | undefined; description?: string | null | undefined },
): Promise<void> {
  const name = t.name ?? existing?.name;
  if (name === undefined) {
    throw fieldError(
      `/body/translations/${locale}/name`,
      'required',
      'A new translation needs a name.',
      'Ad məcburidir.',
    );
  }
  const description = t.description === undefined ? (existing?.description ?? null) : t.description;
  if (existing) {
    await tx
      .update(packagingOptionTranslations)
      .set({ name, description })
      .where(
        and(
          eq(packagingOptionTranslations.packagingOptionId, id),
          eq(packagingOptionTranslations.locale, locale),
        ),
      );
  } else {
    await tx
      .insert(packagingOptionTranslations)
      .values({ packagingOptionId: id, locale, name, description });
  }
}

export async function createPackaging(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: PackagingCreateBody,
): Promise<PackagingDto> {
  const status = body.status ?? 'draft';
  const builderVisible = body.builderVisible ?? false;
  if (builderVisible && status !== 'active') throw builderNeedsActive();
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(packagingOptions)
        .values({
          sku: body.sku,
          capacitySlots: body.capacitySlots,
          priceMinor: body.priceMinor,
          status,
          builderVisible,
          position: body.position ?? 0,
          primaryMediaId: body.primaryMediaId ?? null,
        })
        .returning();
      if (!row) throw new Error('packaging insert returned no row');
      await writeLocale(tx, row.id, 'az', undefined, body.translations.az);
      if (body.translations.en)
        await writeLocale(tx, row.id, 'en', undefined, body.translations.en);
      await setMedia(tx, row.id, body.mediaIds ?? []);
      // Stock row at zero: adjusted through the inventory adjustments endpoint.
      await tx.insert(inventoryItems).values({ packagingOptionId: row.id, onHand: 0 });
      const parts = await readParts(tx, row.id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'packaging.create',
        entityType: 'packaging_option',
        entityId: row.id,
        after: snapshot(row, parts.mediaIds, parts.trs),
        request: req,
      });
      return row.id;
    });
    const dto = await getPackaging(db, id);
    if (!dto) throw new Error('created packaging option vanished');
    return dto;
  } catch (error) {
    throw mapConstraint(error) ?? error;
  }
}

export async function updatePackaging(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: PackagingPatchBody,
): Promise<PackagingDto> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(packagingOptions)
        .where(eq(packagingOptions.id, id))
        .for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const before = await readParts(tx, id);

      const status = patch.status ?? row.status;
      const builderVisible = patch.builderVisible ?? row.builderVisible;
      if (builderVisible && status !== 'active') throw builderNeedsActive();

      // Always written, so side-table edits (translations, media) also bump the version.
      await tx
        .update(packagingOptions)
        .set({
          sku: patch.sku ?? row.sku,
          capacitySlots: patch.capacitySlots ?? row.capacitySlots,
          priceMinor: patch.priceMinor ?? row.priceMinor,
          status,
          builderVisible,
          position: patch.position ?? row.position,
          primaryMediaId:
            patch.primaryMediaId === undefined ? row.primaryMediaId : patch.primaryMediaId,
          updatedAt: req.now,
        })
        .where(eq(packagingOptions.id, id));

      const tr = patch.translations;
      if (tr?.az) {
        await writeLocale(
          tx,
          id,
          'az',
          before.trs.find((t) => t.locale === 'az'),
          tr.az,
        );
      }
      if (tr?.en === null) {
        await tx
          .delete(packagingOptionTranslations)
          .where(
            and(
              eq(packagingOptionTranslations.packagingOptionId, id),
              eq(packagingOptionTranslations.locale, 'en'),
            ),
          );
      } else if (tr?.en) {
        await writeLocale(
          tx,
          id,
          'en',
          before.trs.find((t) => t.locale === 'en'),
          tr.en,
        );
      }
      if (patch.mediaIds !== undefined) await setMedia(tx, id, patch.mediaIds);

      const [after] = await tx.select().from(packagingOptions).where(eq(packagingOptions.id, id));
      if (!after) throw notFound();
      const afterParts = await readParts(tx, id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'packaging.update',
        entityType: 'packaging_option',
        entityId: id,
        before: snapshot(row, before.mediaIds, before.trs),
        after: snapshot(after, afterParts.mediaIds, afterParts.trs),
        request: req,
      });
    });
  } catch (error) {
    throw mapConstraint(error) ?? error;
  }
  const dto = await getPackaging(db, id);
  if (!dto) throw notFound();
  return dto;
}

/**
 * Deletes a packaging option that was never used. An untouched stock row (zero, no movements) goes
 * with it; a composition, stock or ledger history answers 409 `in-use` (archive instead).
 */
export async function deletePackaging(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(packagingOptions)
        .where(eq(packagingOptions.id, id))
        .for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const parts = await readParts(tx, id);
      await tx
        .delete(inventoryItems)
        .where(
          and(
            eq(inventoryItems.packagingOptionId, id),
            eq(inventoryItems.onHand, 0),
            eq(inventoryItems.reserved, 0),
          ),
        );
      await tx.delete(packagingOptions).where(eq(packagingOptions.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'packaging.delete',
        entityType: 'packaging_option',
        entityId: id,
        before: snapshot(row, parts.mediaIds, parts.trs),
        request: req,
      });
    });
  } catch (error) {
    const v = pgViolation(error);
    if (v?.code === '23503' || v?.code === '23001') {
      throw inUse(
        'The packaging option is used by a gift box or has stock history and cannot be deleted; archive it instead.',
      );
    }
    throw error;
  }
}
