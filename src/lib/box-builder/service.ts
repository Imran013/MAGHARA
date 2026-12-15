import 'server-only';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  inventoryItems,
  packagingMedia,
  packagingOptionTranslations,
  packagingOptions,
  productVariants,
  products,
} from '@/db/schema';
import type {
  BuilderPackaging,
  BuilderPackagingList,
  BuilderValidation,
  ValidateBody,
} from '@/contracts/box-builder';
import type { Locale } from '@/contracts/locales';
import { azn, loadImages } from '@/server/catalog-public/common';
import type { Db } from '@/server/context';
import { evaluateBox, type LineFacts, type PackagingFacts, type VariantFacts } from './rules';

/** Builder-visible, active packaging in admin order, with stock and images. */
export async function listBuilderPackaging(db: Db, locale: Locale): Promise<BuilderPackagingList> {
  const rows = await db
    .select({
      id: packagingOptions.id,
      priceMinor: packagingOptions.priceMinor,
      capacitySlots: packagingOptions.capacitySlots,
      primaryMediaId: packagingOptions.primaryMediaId,
      available: sql<number | null>`${inventoryItems.available}`,
    })
    .from(packagingOptions)
    .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
    .where(sql`${packagingOptions.status} = 'active' AND ${packagingOptions.builderVisible}`)
    .orderBy(asc(packagingOptions.position), asc(packagingOptions.id));
  if (rows.length === 0) return { items: [] };
  const ids = rows.map((r) => r.id);
  const [names, media] = await Promise.all([
    db
      .select()
      .from(packagingOptionTranslations)
      .where(inArray(packagingOptionTranslations.packagingOptionId, ids)),
    db
      .select({ packagingId: packagingMedia.packagingOptionId, mediaId: packagingMedia.mediaId })
      .from(packagingMedia)
      .where(inArray(packagingMedia.packagingOptionId, ids))
      .orderBy(asc(packagingMedia.position), asc(packagingMedia.mediaId)),
  ]);
  const images = await loadImages(
    db,
    [
      ...media.map((m) => m.mediaId),
      ...rows.flatMap((r) => (r.primaryMediaId ? [r.primaryMediaId] : [])),
    ],
    locale,
  );

  const items: BuilderPackaging[] = rows.flatMap((r) => {
    const own = names.filter((n) => n.packagingOptionId === r.id);
    const t = own.find((n) => n.locale === locale) ?? own.find((n) => n.locale === 'az');
    if (!t) return [];
    const gallery = media.filter((m) => m.packagingId === r.id).map((m) => m.mediaId);
    const ordered = r.primaryMediaId
      ? [r.primaryMediaId, ...gallery.filter((m) => m !== r.primaryMediaId)]
      : gallery;
    const pics = ordered.flatMap((m) => {
      const img = images.get(m);
      return img ? [img] : [];
    });
    const availableUnits = Math.max(0, r.available ?? 0);
    return [
      {
        id: r.id,
        name: t.name,
        description: t.description,
        price: azn(r.priceMinor),
        capacitySlots: r.capacitySlots,
        image: pics[0] ?? null,
        images: pics,
        available: availableUnits > 0,
        availableUnits,
        contentLocale: t.locale === 'en' ? 'en' : 'az',
      },
    ];
  });
  return { items };
}

/**
 * Stateless check of a custom box. Facts are read in two queries, then judged by `evaluateBox`;
 * prices always come from the database, never from the request.
 */
export async function validateBox(db: Db, body: ValidateBody): Promise<BuilderValidation> {
  const variantIds = [...new Set(body.items.map((i) => i.variantId))];
  const [pkgRows, variantRows] = await Promise.all([
    db
      .select({
        priceMinor: packagingOptions.priceMinor,
        capacitySlots: packagingOptions.capacitySlots,
        status: packagingOptions.status,
        builderVisible: packagingOptions.builderVisible,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(packagingOptions)
      .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
      .where(eq(packagingOptions.id, body.packagingId)),
    variantIds.length === 0
      ? Promise.resolve([])
      : db
          .select({
            id: productVariants.id,
            priceMinor: productVariants.priceMinor,
            variantStatus: productVariants.status,
            productStatus: products.status,
            kind: products.kind,
            boxEligible: products.boxEligible,
            salesEnabled: sql<boolean>`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
            available: sql<number | null>`${inventoryItems.available}`,
          })
          .from(productVariants)
          .innerJoin(products, eq(products.id, productVariants.productId))
          .leftJoin(inventoryItems, eq(inventoryItems.variantId, productVariants.id))
          .where(inArray(productVariants.id, variantIds)),
  ]);

  const p = pkgRows[0];
  const packaging: PackagingFacts | null = p
    ? {
        priceMinor: p.priceMinor,
        capacitySlots: p.capacitySlots,
        active: p.status === 'active',
        builderVisible: p.builderVisible,
        available: Math.max(0, p.available ?? 0),
      }
    : null;
  const byId = new Map<string, VariantFacts>(
    variantRows.map((v) => [
      v.id,
      {
        priceMinor: v.priceMinor,
        variantActive: v.variantStatus === 'active',
        published: v.productStatus === 'published',
        salesEnabled: v.salesEnabled,
        boxEligible: v.boxEligible && v.kind === 'standard',
        available: Math.max(0, v.available ?? 0),
      },
    ]),
  );
  const lines: LineFacts[] = body.items.map((i) => ({
    variantId: i.variantId,
    quantity: i.quantity,
    variant: byId.get(i.variantId) ?? null,
  }));
  return evaluateBox(packaging, lines, body.giftMessage);
}
