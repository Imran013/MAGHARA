import 'server-only';
import { and, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import {
  attributeOptions,
  giftBoxComponents,
  giftBoxCompositions,
  inventoryItems,
  packagingOptions,
  productAttributeValues,
  productCategories,
  productVariants,
  products,
} from '@/db/schema';
import type { PublicAttrFilter } from '@/contracts/catalog-public';

/** A SQL condition (the `SQL` class itself is banned from imports, SEC-18). */
export type Cond = ReturnType<typeof sql>;

/**
 * Sellable units of a gift box: it has no stock of its own. Mirrors the box page rules
 * (`lib/storefront-boxes`): active packaging with stock and every component active, published,
 * with sales enabled and enough stock; otherwise 0.
 */
export function boxUnits(productId: Cond): Cond {
  return sql`COALESCE((SELECT CASE WHEN bool_and(cv.status = 'active' AND cp.status = 'published' AND EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = cp.id AND a.sales_enabled))
    THEN GREATEST(0, LEAST(COALESCE(pi.available, 0), MIN(COALESCE(ci.available, 0) / gc.quantity)))
    ELSE 0 END
    FROM ${giftBoxCompositions} bc
    JOIN ${packagingOptions} po ON po.id = bc.packaging_option_id AND po.status = 'active'
    LEFT JOIN ${inventoryItems} pi ON pi.packaging_option_id = po.id
    JOIN ${giftBoxComponents} gc ON gc.product_id = bc.product_id
    JOIN ${productVariants} cv ON cv.id = gc.variant_id
    JOIN ${products} cp ON cp.id = cv.product_id
    LEFT JOIN ${inventoryItems} ci ON ci.variant_id = cv.id
    WHERE bc.product_id = ${productId}
    GROUP BY bc.product_id, pi.available), 0)::int`;
}

/** The one in-stock rule for products, shared by the filter and every `inStock` flag. */
export function inStockCond(): Cond {
  return sql`CASE WHEN ${products.kind} = 'gift_box'
    THEN ${boxUnits(sql`${products.id}`)} > 0
    ELSE EXISTS (SELECT 1 FROM ${productVariants} sv JOIN ${inventoryItems} si ON si.variant_id = sv.id WHERE sv.product_id = ${products.id} AND sv.status = 'active' AND si.available > 0)
  END`;
}

/**
 * The base predicate (ADR-022 section 2.4): published, price known, age-restriction sales enabled
 * (fail closed through `product_age_effective_v`), and the `sold_separately` / `boxEligible` rule.
 * It applies to items, facet counts and price bounds, and is never dropped.
 */
export function baseVisible(opts: { kind?: 'standard' | 'gift_box'; boxEligible: boolean }): Cond {
  const parts: (Cond | undefined)[] = [
    eq(products.status, 'published'),
    isNotNull(products.priceFromMinor),
    sql`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
    opts.boxEligible
      ? and(eq(products.boxEligible, true), eq(products.kind, 'standard'))
      : eq(products.soldSeparately, true),
    opts.kind ? eq(products.kind, opts.kind) : undefined,
  ];
  return and(...parts) as Cond;
}

/** A visibility check that ignores kind and `sold_separately` (the product page, builder variants). */
export function publishedVisible(): Cond {
  return and(
    eq(products.status, 'published'),
    sql`EXISTS (SELECT 1 FROM product_age_effective_v a WHERE a.product_id = ${products.id} AND a.sales_enabled)`,
  ) as Cond;
}

export interface FilterSet {
  readonly categoryIds?: readonly string[] | undefined;
  /** Resolved brand ids; `null` = brands were requested but none exist (matches nothing). */
  readonly brandIds?: readonly string[] | null | undefined;
  readonly priceMin?: number | undefined;
  readonly priceMax?: number | undefined;
  /** Attribute id -> option codes. */
  readonly attr: readonly { readonly attributeId: string; readonly values: readonly string[] }[];
  readonly inStock: boolean;
}

export type FacetName = 'brand' | 'price';

/** Filter conditions; `except` drops the facet's own filter (disjunctive counts). */
export function filterConditions(f: FilterSet, except?: FacetName): Cond[] {
  const out: Cond[] = [];
  if (f.categoryIds) {
    out.push(
      sql`EXISTS (SELECT 1 FROM ${productCategories} pc WHERE pc.product_id = ${products.id} AND pc.category_id IN (${sql.join(
        f.categoryIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )}))`,
    );
  }
  if (except !== 'brand' && f.brandIds !== undefined) {
    out.push(
      f.brandIds === null || f.brandIds.length === 0
        ? sql`false`
        : inArray(products.brandId, [...f.brandIds]),
    );
  }
  if (except !== 'price') {
    if (f.priceMin !== undefined) out.push(gte(products.priceFromMinor, f.priceMin));
    if (f.priceMax !== undefined) out.push(lte(products.priceFromMinor, f.priceMax));
  }
  for (const a of f.attr) {
    out.push(
      sql`EXISTS (SELECT 1 FROM ${productAttributeValues} pav JOIN ${attributeOptions} ao ON ao.id = pav.option_id WHERE pav.product_id = ${products.id} AND pav.attribute_id = ${a.attributeId}::uuid AND ao.code::text IN (${sql.join(
        a.values.map((v) => sql`${v}`),
        sql`, `,
      )}))`,
    );
  }
  if (f.inStock) out.push(inStockCond());
  return out;
}

export type { PublicAttrFilter };
