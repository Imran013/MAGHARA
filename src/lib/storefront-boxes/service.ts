import 'server-only';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  giftBoxComponents,
  giftBoxCompositions,
  inventoryItems,
  packagingMedia,
  packagingOptionTranslations,
  packagingOptions,
  productMedia,
  productTranslations,
  productVariants,
  products,
} from '@/db/schema';
import type { ProductListQuery, PublicImage, PublicProductItem } from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';
import type {
  BoxListQuery,
  BoxUnavailableReason,
  PublicBoxComponent,
  PublicBoxDetail,
  PublicBoxItem,
  PublicBoxList,
  PublicBoxPackaging,
} from '@/contracts/storefront-boxes';
import type { Db } from '@/server/context';
import { loadImages } from '@/server/catalog-public/common';
import { listPublicProducts } from '@/server/catalog-public/listing';
import { getPublicProduct } from '@/server/catalog-public/product';

interface BoxState {
  readonly units: number;
  readonly reason: BoxUnavailableReason | null;
  readonly itemCount: number;
  readonly packaging: { readonly name: string; readonly imageId: string | null } | null;
  readonly components: readonly {
    readonly productSlug: string;
    readonly name: string;
    readonly quantity: number;
    readonly imageId: string | null;
    readonly available: boolean;
  }[];
}

/**
 * Availability and contents of boxes: available only when the packaging is active with stock and
 * every component variant is active, on a published product with sales enabled, with enough stock.
 * Otherwise 0 units and a reason. Components that are not visible are never returned (no leaks).
 */
async function loadStates(
  db: Db,
  ids: readonly string[],
  locale: Locale,
): Promise<Map<string, BoxState>> {
  const out = new Map<string, BoxState>();
  if (ids.length === 0) return out;
  const [pkgRows, compRows] = await Promise.all([
    db
      .select({
        boxId: giftBoxCompositions.productId,
        status: packagingOptions.status,
        primaryMediaId: packagingOptions.primaryMediaId,
        packagingId: packagingOptions.id,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(giftBoxCompositions)
      .innerJoin(packagingOptions, eq(packagingOptions.id, giftBoxCompositions.packagingOptionId))
      .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
      .where(inArray(giftBoxCompositions.productId, [...ids])),
    db
      .select({
        boxId: giftBoxComponents.productId,
        quantity: giftBoxComponents.quantity,
        variantStatus: productVariants.status,
        productId: products.id,
        productStatus: products.status,
        salesEnabled: sql<boolean>`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(giftBoxComponents)
      .innerJoin(productVariants, eq(productVariants.id, giftBoxComponents.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .leftJoin(inventoryItems, eq(inventoryItems.variantId, giftBoxComponents.variantId))
      .where(inArray(giftBoxComponents.productId, [...ids]))
      .orderBy(asc(giftBoxComponents.id)),
  ]);

  const visible = (c: (typeof compRows)[number]) =>
    c.productStatus === 'published' && c.variantStatus === 'active' && c.salesEnabled;
  const visibleProductIds = [...new Set(compRows.filter(visible).map((c) => c.productId))];
  const packagingIds = pkgRows.filter((p) => p.status === 'active').map((p) => p.packagingId);
  const [names, firstMedia, pkgNames, pkgMedia] = await Promise.all([
    visibleProductIds.length
      ? db
          .select({
            productId: productTranslations.productId,
            locale: productTranslations.locale,
            name: productTranslations.name,
            slug: productTranslations.slug,
          })
          .from(productTranslations)
          .where(inArray(productTranslations.productId, visibleProductIds))
      : Promise.resolve([]),
    visibleProductIds.length
      ? db
          .select({ productId: productMedia.productId, mediaId: productMedia.mediaId })
          .from(productMedia)
          .where(inArray(productMedia.productId, visibleProductIds))
          .orderBy(asc(productMedia.position), asc(productMedia.mediaId))
      : Promise.resolve([]),
    packagingIds.length
      ? db
          .select()
          .from(packagingOptionTranslations)
          .where(inArray(packagingOptionTranslations.packagingOptionId, packagingIds))
      : Promise.resolve([]),
    packagingIds.length
      ? db
          .select({
            packagingId: packagingMedia.packagingOptionId,
            mediaId: packagingMedia.mediaId,
          })
          .from(packagingMedia)
          .where(inArray(packagingMedia.packagingOptionId, packagingIds))
          .orderBy(asc(packagingMedia.position), asc(packagingMedia.mediaId))
      : Promise.resolve([]),
  ]);
  const imageOf = new Map<string, string>();
  for (const m of firstMedia) if (!imageOf.has(m.productId)) imageOf.set(m.productId, m.mediaId);

  for (const id of ids) {
    const pkg = pkgRows.find((p) => p.boxId === id);
    const comps = compRows.filter((c) => c.boxId === id);
    const pkgActive = pkg?.status === 'active';
    let reason: BoxUnavailableReason | null = null;
    let units = 0;
    if (comps.length === 0) reason = 'no-contents';
    else if (!pkg || !pkgActive) reason = 'packaging';
    else if (!comps.every(visible)) reason = 'component';
    if (reason === null && pkg) {
      units = Math.min(
        Math.max(0, pkg.available ?? 0),
        ...comps.map((c) => Math.floor(Math.max(0, c.available ?? 0) / c.quantity)),
      );
      if (units < 1) reason = 'stock';
    }

    const pkgOwn = pkg
      ? (pkgNames.find((n) => n.packagingOptionId === pkg.packagingId && n.locale === locale) ??
        pkgNames.find((n) => n.packagingOptionId === pkg.packagingId && n.locale === 'az'))
      : undefined;
    out.set(id, {
      units,
      reason,
      itemCount: comps.reduce((sum, c) => sum + c.quantity, 0),
      packaging:
        pkg && pkgActive && pkgOwn
          ? {
              name: pkgOwn.name,
              imageId:
                pkg.primaryMediaId ??
                pkgMedia.find((m) => m.packagingId === pkg.packagingId)?.mediaId ??
                null,
            }
          : null,
      components: comps.flatMap((c) => {
        if (!visible(c)) return [];
        const rows = names.filter((n) => n.productId === c.productId);
        const n = rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === 'az');
        if (!n) return [];
        return [
          {
            productSlug: n.slug,
            name: n.name,
            quantity: c.quantity,
            imageId: imageOf.get(c.productId) ?? null,
            available: Math.max(0, c.available ?? 0) >= c.quantity,
          },
        ];
      }),
    });
  }
  return out;
}

const NO_STATE: BoxState = {
  units: 0,
  reason: 'no-contents',
  itemCount: 0,
  packaging: null,
  components: [],
};

function toItem(p: PublicProductItem, s: BoxState): PublicBoxItem {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    price: p.priceFrom,
    compareAt: p.compareAt,
    image: p.image,
    ageRestricted: p.ageRestricted,
    availableUnits: s.units,
    available: s.reason === null,
    unavailableReason: s.reason,
    itemCount: s.itemCount,
    defaultVariantId: p.defaultVariantId,
    contentLocale: p.contentLocale,
  };
}

/** Published gift boxes, cursor paginated through the shared product listing (`kind=gift_box`). */
export async function listPublicBoxes(
  db: Db,
  cursorKey: Uint8Array,
  query: BoxListQuery,
): Promise<PublicBoxList> {
  const q: ProductListQuery = {
    locale: query.locale,
    kind: 'gift_box',
    boxEligible: false,
    brand: [],
    attr: [],
    inStock: false,
    sort: query.sort,
    limit: query.limit,
    ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
  };
  const list = await listPublicProducts(db, cursorKey, q);
  const states = await loadStates(
    db,
    list.items.map((i) => i.id),
    query.locale,
  );
  return {
    items: list.items.map((i) => toItem(i, states.get(i.id) ?? NO_STATE)),
    nextCursor: list.nextCursor,
    ...(list.total !== undefined ? { total: list.total } : {}),
  };
}

export type BoxLookup =
  | { readonly kind: 'found'; readonly box: PublicBoxDetail }
  | { readonly kind: 'redirect'; readonly slug: string }
  | { readonly kind: 'not-found' };

/** Box page data by slug. A standard product's slug answers not-found here. */
export async function getPublicBox(db: Db, slug: string, locale: Locale): Promise<BoxLookup> {
  const found = await getPublicProduct(db, slug, { locale });
  if (found.kind === 'not-found') return found;
  if (found.kind === 'redirect') {
    const target = await getPublicProduct(db, found.slug, { locale });
    return target.kind === 'found' && target.product.kind === 'gift_box'
      ? { kind: 'redirect', slug: found.slug }
      : { kind: 'not-found' };
  }
  const p = found.product;
  if (p.kind !== 'gift_box') return { kind: 'not-found' };
  const s = (await loadStates(db, [p.id], locale)).get(p.id) ?? NO_STATE;
  const imageIds = [
    ...s.components.flatMap((c) => (c.imageId ? [c.imageId] : [])),
    ...(s.packaging?.imageId ? [s.packaging.imageId] : []),
  ];
  const images = await loadImages(db, imageIds, locale);
  const img = (id: string | null): PublicImage | null => (id ? (images.get(id) ?? null) : null);
  const packaging: PublicBoxPackaging | null = s.packaging
    ? { name: s.packaging.name, image: img(s.packaging.imageId) }
    : null;
  const components: PublicBoxComponent[] = s.components.map((c) => ({
    productSlug: c.productSlug,
    name: c.name,
    quantity: c.quantity,
    image: img(c.imageId),
    available: c.available,
  }));
  const box: PublicBoxDetail = {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    breadcrumb: p.breadcrumb,
    media: p.media,
    price: p.priceFrom,
    compareAt: p.variants[0]?.compareAt ?? null,
    image: p.media[0] ?? null,
    ageRestricted: p.ageRestricted,
    availableUnits: s.units,
    available: s.reason === null,
    unavailableReason: s.reason,
    itemCount: s.itemCount,
    defaultVariantId: p.defaultVariantId,
    contentLocale: p.contentLocale,
    packaging,
    components,
  };
  return { kind: 'found', box };
}
