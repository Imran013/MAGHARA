import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNotNull, min, max, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  attributes,
  brands,
  productMedia,
  productTranslations,
  productVariants,
  products,
} from '@/db/schema';
import type {
  AppliedFilters,
  BrandFacet,
  PriceFacet,
  ProductListQuery,
  PublicBrand,
  PublicProductItem,
  PublicProductList,
} from '@/contracts/catalog-public';
import type { Db } from '../context';
import { signCursor, verifyCursor } from '../shared';
import { resolveCategorySubtree } from './categories';
import { azn, loadImages, notFound, validation } from './common';
import { loadPromoPricer } from './promo-price';
import {
  baseVisible,
  filterConditions,
  inStockCond,
  type Cond,
  type FilterSet,
} from './predicates';

const MAX_BRAND_FACET_VALUES = 50;
const SCOPE = 'v1|GET /api/v1/products';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TS = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:\d{2})?)$/;

const badCursor = () => validation('/query/cursor', 'invalid_cursor', 'Kursor düzgün deyil.');

/** Filter-bound cursor scope: route, sort and a hash of the normalised filter set (incl. locale). */
function cursorScope(applied: AppliedFilters): string {
  const { sort, ...filters } = applied;
  const hash = createHash('sha256').update(JSON.stringify(filters)).digest('base64url');
  return `${SCOPE}|${sort}|${hash}`;
}

export async function listPublicProducts(
  db: Db,
  cursorKey: Uint8Array,
  query: ProductListQuery,
): Promise<PublicProductList> {
  const { locale } = query;

  // ---- resolve slug-valued filters (slugs reach SQL only as bound parameters) ----
  let categoryIds: string[] | undefined;
  if (query.category !== undefined) {
    const ids = await resolveCategorySubtree(db, query.category);
    if (!ids) throw notFound();
    categoryIds = ids;
  }
  let brandIds: string[] | undefined;
  let selectedBrands: { id: string; slug: string; name: string }[] = [];
  if (query.brand.length > 0) {
    selectedBrands = await db
      .select({ id: brands.id, slug: brands.slug, name: sql<string>`${brands.name}::text` })
      .from(brands)
      .where(inArray(brands.slug, [...query.brand]));
    brandIds = selectedBrands.map((b) => b.id); // unknown slugs match nothing, no error
  }
  const attrFilters: { attributeId: string; values: readonly string[] }[] = [];
  if (query.attr.length > 0) {
    const rows = await db
      .select({ id: attributes.id, code: sql<string>`${attributes.code}::text` })
      .from(attributes)
      .where(
        and(
          eq(attributes.isFilterable, true),
          inArray(
            sql`${attributes.code}::text`,
            query.attr.map((a) => a.code),
          ),
        ),
      );
    const byCode = new Map(rows.map((r) => [r.code, r.id]));
    for (const a of query.attr) {
      const attributeId = byCode.get(a.code);
      if (!attributeId) {
        throw validation(`/query/attr.${a.code}`, 'unknown_attribute', 'Naməlum filtr kodu.');
      }
      attrFilters.push({ attributeId, values: a.values });
    }
  }

  const filters: FilterSet = {
    categoryIds,
    brandIds: query.brand.length > 0 ? (brandIds ?? []) : undefined,
    priceMin: query.priceMin,
    priceMax: query.priceMax,
    attr: attrFilters,
    inStock: query.inStock,
  };
  const base = baseVisible({
    ...(query.kind ? { kind: query.kind } : {}),
    boxEligible: query.boxEligible,
  });
  const applied: AppliedFilters = {
    locale,
    category: query.category ?? null,
    kind: query.kind ?? null,
    boxEligible: query.boxEligible,
    brand: query.brand,
    priceMin: query.priceMin ?? null,
    priceMax: query.priceMax ?? null,
    attr: Object.fromEntries(query.attr.map((a) => [a.code, a.values])),
    inStock: query.inStock,
    sort: query.sort,
  };
  const scope = cursorScope(applied);

  // ---- keyset ----
  const sort = query.sort === 'position' ? 'newest' : query.sort;
  const conds: Cond[] = [base, ...filterConditions(filters)];
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [key, id] = v ?? [];
    if (v?.length !== 2 || key === undefined || id === undefined || !UUID.test(id)) {
      throw badCursor();
    }
    if (sort === 'newest') {
      if (!TS.test(key)) throw badCursor();
      conds.push(
        sql`(${products.publishedAt}, ${products.id}) < (${key}::timestamptz, ${id}::uuid)`,
      );
    } else {
      if (!/^\d{1,13}$/.test(key)) throw badCursor();
      conds.push(
        sort === 'price'
          ? sql`(${products.priceFromMinor}, ${products.id}) > (${key}::bigint, ${id}::uuid)`
          : sql`(${products.priceFromMinor}, ${products.id}) < (${key}::bigint, ${id}::uuid)`,
      );
    }
  }
  const order =
    sort === 'newest'
      ? [desc(products.publishedAt), desc(products.id)]
      : sort === 'price'
        ? [asc(products.priceFromMinor), asc(products.id)]
        : [desc(products.priceFromMinor), desc(products.id)];

  const tl = alias(productTranslations, 'tl');
  const az = alias(productTranslations, 'az');
  const rows = await db
    .select({
      id: products.id,
      kind: products.kind,
      boxEligible: products.boxEligible,
      brandId: products.brandId,
      priceFrom: products.priceFromMinor,
      priceTo: products.priceToMinor,
      publishedAtText: sql<string>`${products.publishedAt}::text`,
      slug: sql<string>`COALESCE(${tl.slug}, ${az.slug})`,
      name: sql<string>`COALESCE(${tl.name}, ${az.name})`,
      own: sql<boolean>`${tl.name} IS NOT NULL`,
    })
    .from(products)
    .innerJoin(az, and(eq(az.productId, products.id), eq(az.locale, 'az')))
    .leftJoin(tl, and(eq(tl.productId, products.id), eq(tl.locale, locale)))
    .where(and(...conds))
    .orderBy(...order)
    .limit(query.limit + 1);

  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > query.limit && last
      ? signCursor(cursorKey, scope, [
          sort === 'newest' ? last.publishedAtText : String(last.priceFrom ?? 0),
          last.id,
        ])
      : null;

  const items = await hydrate(db, page, locale);
  const result: PublicProductList = { items, nextCursor, appliedFilters: applied };
  if (query.cursor !== undefined) return result;

  // ---- first page only: facets and total (disjunctive, always under the base predicate) ----
  const [totalRow] = await db
    .select({ n: count() })
    .from(products)
    .where(and(base, ...filterConditions(filters)));
  const brandRows = await db
    .select({ brandId: products.brandId, n: count() })
    .from(products)
    .where(and(base, ...filterConditions(filters, 'brand'), isNotNull(products.brandId)))
    .groupBy(products.brandId);
  const [priceRow] = await db
    .select({ lo: min(products.priceFromMinor), hi: max(products.priceFromMinor) })
    .from(products)
    .where(and(base, ...filterConditions(filters, 'price')));

  const counts = new Map(brandRows.flatMap((r) => (r.brandId ? [[r.brandId, r.n] as const] : [])));
  const names = new Map<string, { slug: string; name: string }>();
  for (const b of selectedBrands) names.set(b.id, b);
  const missing = [...counts.keys()].filter((id) => !names.has(id));
  if (missing.length > 0) {
    const found = await db
      .select({ id: brands.id, slug: brands.slug, name: sql<string>`${brands.name}::text` })
      .from(brands)
      .where(inArray(brands.id, missing));
    for (const b of found) names.set(b.id, b);
  }
  const selectedIds = new Set(selectedBrands.map((b) => b.id));
  const all = [...new Set([...counts.keys(), ...selectedIds])]
    .flatMap((id) => {
      const b = names.get(id);
      return b ? [{ id, ...b, count: counts.get(id) ?? 0 }] : [];
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  const top = all.filter((b, i) => i < MAX_BRAND_FACET_VALUES || selectedIds.has(b.id));
  const brandFacet: BrandFacet = {
    kind: 'brand',
    display: 'checkbox',
    values: top.map((b) => ({
      value: b.slug,
      label: b.name,
      count: b.count,
      selected: selectedIds.has(b.id),
    })),
  };
  const priceFacet: PriceFacet = {
    kind: 'price',
    display: 'range',
    min: priceRow?.lo != null ? azn(Number(priceRow.lo)) : null,
    max: priceRow?.hi != null ? azn(Number(priceRow.hi)) : null,
  };
  return { ...result, facets: [brandFacet, priceFacet], total: totalRow?.n ?? 0 };
}

export interface ItemRow {
  id: string;
  kind: string;
  boxEligible: boolean;
  brandId: string | null;
  priceFrom: number | null;
  priceTo: number | null;
  slug: string;
  name: string;
  own: boolean;
}

/** Brand, image, stock, default variant and restriction flag for a page of products (batched). */
export async function hydrate(
  db: Db,
  page: readonly ItemRow[],
  locale: 'az' | 'en',
): Promise<PublicProductItem[]> {
  if (page.length === 0) return [];
  const ids = page.map((r) => r.id);
  const brandIds = [...new Set(page.flatMap((r) => (r.brandId ? [r.brandId] : [])))];
  const [brandRows, mediaRows, variantRows, ageRows, stockRows] = await Promise.all([
    brandIds.length
      ? db
          .select({ id: brands.id, slug: brands.slug, name: sql<string>`${brands.name}::text` })
          .from(brands)
          .where(inArray(brands.id, brandIds))
      : Promise.resolve([]),
    db
      .select({ productId: productMedia.productId, mediaId: productMedia.mediaId })
      .from(productMedia)
      .where(inArray(productMedia.productId, ids))
      .orderBy(asc(productMedia.position), asc(productMedia.mediaId)),
    db
      .select({
        id: productVariants.id,
        productId: productVariants.productId,
        compareAt: productVariants.compareAtMinor,
      })
      .from(productVariants)
      .where(and(inArray(productVariants.productId, ids), eq(productVariants.status, 'active')))
      .orderBy(asc(productVariants.position), asc(productVariants.id)),
    db
      .select({ id: sql<string>`product_id`, restricted: sql<boolean>`is_restricted` })
      .from(sql`product_age_effective_v`)
      .where(
        sql`product_id IN (${sql.join(
          ids.map((i) => sql`${i}::uuid`),
          sql`, `,
        )})`,
      ),
    db
      .select({ id: products.id })
      .from(products)
      .where(and(inArray(products.id, ids), inStockCond())),
  ]);
  const inStock = new Set(stockRows.map((s) => s.id));
  const firstMedia = new Map<string, string>();
  for (const m of mediaRows)
    if (!firstMedia.has(m.productId)) firstMedia.set(m.productId, m.mediaId);
  const images = await loadImages(db, [...firstMedia.values()], locale);
  const pricer = await loadPromoPricer(db, ids);
  const brandById = new Map<string, PublicBrand>(
    brandRows.map((b) => [b.id, { slug: b.slug, name: b.name }]),
  );
  const restricted = new Map(ageRows.map((a) => [a.id, a.restricted]));
  return page.map((r) => {
    const vs = variantRows.filter((v) => v.productId === r.id);
    const first = vs[0];
    const mediaId = firstMedia.get(r.id);
    const promo = pricer.priceOf(r.id, r.priceFrom ?? 0);
    return {
      id: r.id,
      slug: r.slug,
      kind: r.kind as 'standard' | 'gift_box',
      name: r.name,
      brand: r.brandId ? (brandById.get(r.brandId) ?? null) : null,
      priceFrom: azn(r.priceFrom ?? 0),
      priceTo: azn(r.priceTo ?? r.priceFrom ?? 0),
      compareAt: first?.compareAt != null ? azn(first.compareAt) : null,
      discountedPrice: promo?.discountedPrice ?? null,
      promotionLabel: promo?.promotionLabel ?? null,
      image: mediaId ? (images.get(mediaId) ?? null) : null,
      inStock: inStock.has(r.id),
      boxEligible: r.boxEligible,
      ageRestricted: restricted.get(r.id) ?? false,
      defaultVariantId: first?.id ?? null,
      variantCount: vs.length,
      contentLocale: r.own ? locale : 'az',
    };
  });
}
