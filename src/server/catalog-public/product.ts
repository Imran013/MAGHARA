import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  attributeOptionTranslations,
  attributeOptions,
  attributeTranslations,
  attributes,
  brands,
  inventoryItems,
  productAttributeValueTexts,
  productAttributeValues,
  productCategories,
  productMedia,
  productTranslations,
  productVariants,
  products,
  slugRedirects,
} from '@/db/schema';
import type {
  ProductDetailQuery,
  PublicAttribute,
  PublicProductDetail,
  PublicVariant,
} from '@/contracts/catalog-public';
import type { Locale } from '@/contracts/locales';
import type { Db } from '../context';
import { breadcrumbOf } from './categories';
import { azn, loadImages } from './common';
import { loadPromoPricer, type PromoPricer } from './promo-price';
import { boxUnits, publishedVisible } from './predicates';

export type ProductLookup =
  | { readonly kind: 'found'; readonly product: PublicProductDetail }
  /** A known slug that is not the canonical one for the requested locale (other locale or retired). */
  | { readonly kind: 'redirect'; readonly slug: string }
  | { readonly kind: 'not-found' };

/** Route templates of the storefront product page per locale (ADR-022 section 1.1). */
const pagePath = (locale: Locale, slug: string) =>
  locale === 'en' ? `/en/product/${slug}` : `/mehsul/${slug}`;

/** Product id behind a slug: a live slug in any locale, else a retired one (`slug_redirects`). */
async function productIdBySlug(db: Db, slug: string): Promise<string | null> {
  const [live] = await db
    .select({ id: productTranslations.productId })
    .from(productTranslations)
    .where(eq(productTranslations.slug, slug));
  if (live) return live.id;
  const [old] = await db
    .select({ id: slugRedirects.productId })
    .from(slugRedirects)
    .where(and(eq(slugRedirects.entityType, 'product'), eq(slugRedirects.oldSlug, slug)));
  return old?.id ?? null;
}

/**
 * Product page data. Visibility (published, age-restriction sales enabled) is checked before any
 * redirect, so a hidden product answers 404 for every slug.
 */
export async function getPublicProduct(
  db: Db,
  slug: string,
  query: ProductDetailQuery,
): Promise<ProductLookup> {
  const { locale } = query;
  const id = await productIdBySlug(db, slug);
  if (!id) return { kind: 'not-found' };
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, id), publishedVisible()));
  if (!row || row.priceFromMinor === null) return { kind: 'not-found' };

  const trs = await db
    .select()
    .from(productTranslations)
    .where(eq(productTranslations.productId, id));
  const az = trs.find((t) => t.locale === 'az');
  if (!az) return { kind: 'not-found' };
  const en = trs.find((t) => t.locale === 'en');
  const own = locale === 'en' ? en : az;
  const canonical = (own ?? az).slug;
  if (slug !== canonical) return { kind: 'redirect', slug: canonical };

  const [media, vrows, ageRows, brandRow, cats] = await Promise.all([
    db
      .select({ mediaId: productMedia.mediaId })
      .from(productMedia)
      .where(eq(productMedia.productId, id))
      .orderBy(asc(productMedia.position), asc(productMedia.mediaId)),
    db
      .select({
        v: productVariants,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(productVariants)
      .leftJoin(inventoryItems, eq(inventoryItems.variantId, productVariants.id))
      .where(and(eq(productVariants.productId, id), eq(productVariants.status, 'active')))
      .orderBy(asc(productVariants.position), asc(productVariants.id)),
    db
      .select({ restricted: sql<boolean>`is_restricted` })
      .from(sql`product_age_effective_v`)
      .where(sql`product_id = ${id}::uuid`),
    row.brandId
      ? db
          .select({ slug: brands.slug, name: sql<string>`${brands.name}::text` })
          .from(brands)
          .where(eq(brands.id, row.brandId))
      : Promise.resolve([]),
    db
      .select({ id: productCategories.categoryId })
      .from(productCategories)
      .where(eq(productCategories.productId, id)),
  ]);

  const images = await loadImages(
    db,
    media.map((m) => m.mediaId),
    locale,
  );
  // A gift box variant has no stock row: its units come from packaging and components.
  let stocked = vrows;
  if (row.kind === 'gift_box') {
    const [box] = await db
      .select({ units: sql<number>`${boxUnits(sql`${id}::uuid`)}` })
      .from(products)
      .where(eq(products.id, id));
    stocked = vrows.map((r) => ({ ...r, available: box?.units ?? 0 }));
  }
  const variants = await variantsOf(db, stocked, locale, await loadPromoPricer(db, [id]), id);
  const attributesOut = await pdpAttributes(db, id, locale);
  const primary = row.primaryCategoryId ?? cats[0]?.id;
  const breadcrumb = primary ? await breadcrumbOf(db, primary, locale) : [];
  const first = vrows[0]?.v;

  const product: PublicProductDetail = {
    id,
    slug: canonical,
    kind: row.kind as 'standard' | 'gift_box',
    name: own?.name ?? az.name,
    description: own?.description ?? az.description,
    seoTitle: own?.seoTitle ?? az.seoTitle,
    seoDescription: own?.seoDescription ?? az.seoDescription,
    brand: brandRow[0] ?? null,
    breadcrumb,
    media: media.flatMap((m) => {
      const img = images.get(m.mediaId);
      return img ? [img] : [];
    }),
    variants,
    attributes: attributesOut,
    priceFrom: azn(row.priceFromMinor),
    priceTo: azn(row.priceToMinor ?? row.priceFromMinor),
    inStock: variants.some((v) => v.inStock),
    boxEligible: row.boxEligible,
    soldSeparately: row.soldSeparately,
    ageRestricted: ageRows[0]?.restricted ?? false,
    defaultVariantId: first?.id ?? null,
    contentLocale: own ? locale : 'az',
    alternates: {
      az: pagePath('az', az.slug),
      en: en ? pagePath('en', en.slug) : null,
    },
  };
  return { kind: 'found', product };
}

async function variantsOf(
  db: Db,
  rows: readonly {
    v: typeof productVariants.$inferSelect;
    available: number | null;
  }[],
  locale: Locale,
  pricer: PromoPricer,
  productId: string,
): Promise<PublicVariant[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.v.id);
  const opt = alias(attributeOptionTranslations, 'opt');
  const optAz = alias(attributeOptionTranslations, 'opt_az');
  const attrTr = alias(attributeTranslations, 'attr_tr');
  const attrAz = alias(attributeTranslations, 'attr_az');
  const axis = await db
    .select({
      variantId: productAttributeValues.variantId,
      attrCode: sql<string>`${attributes.code}::text`,
      attrName: sql<string>`COALESCE(${attrTr.name}, ${attrAz.name}, ${attributes.code}::text)`,
      optCode: sql<string>`${attributeOptions.code}::text`,
      optLabel: sql<string>`COALESCE(${opt.label}, ${optAz.label}, ${attributeOptions.code}::text)`,
      position: attributes.position,
    })
    .from(productAttributeValues)
    .innerJoin(attributes, eq(attributes.id, productAttributeValues.attributeId))
    .innerJoin(attributeOptions, eq(attributeOptions.id, productAttributeValues.optionId))
    .leftJoin(attrTr, and(eq(attrTr.attributeId, attributes.id), eq(attrTr.locale, locale)))
    .leftJoin(attrAz, and(eq(attrAz.attributeId, attributes.id), eq(attrAz.locale, 'az')))
    .leftJoin(opt, and(eq(opt.optionId, attributeOptions.id), eq(opt.locale, locale)))
    .leftJoin(optAz, and(eq(optAz.optionId, attributeOptions.id), eq(optAz.locale, 'az')))
    .where(inArray(productAttributeValues.variantId, ids))
    .orderBy(asc(attributes.position), asc(attributes.code));
  return rows.map(({ v, available }) => {
    const avail = Math.max(0, available ?? 0);
    const promo = pricer.priceOf(productId, v.priceMinor);
    return {
      id: v.id,
      sku: v.sku,
      price: azn(v.priceMinor),
      compareAt: v.compareAtMinor !== null ? azn(v.compareAtMinor) : null,
      discountedPrice: promo?.discountedPrice ?? null,
      promotionLabel: promo?.promotionLabel ?? null,
      available: avail,
      inStock: avail > 0,
      options: axis
        .filter((a) => a.variantId === v.id)
        .map((a) => ({
          attribute: { code: a.attrCode, name: a.attrName },
          option: { code: a.optCode, label: a.optLabel },
        })),
    };
  });
}

/** Product-level attributes flagged `show_on_pdp`, with locale fallback. */
async function pdpAttributes(
  db: Db,
  productId: string,
  locale: Locale,
): Promise<PublicAttribute[]> {
  const attrTr = alias(attributeTranslations, 'attr_tr');
  const attrAz = alias(attributeTranslations, 'attr_az');
  const rows = await db
    .select({
      valueId: productAttributeValues.id,
      attributeId: attributes.id,
      code: sql<string>`${attributes.code}::text`,
      type: attributes.type,
      name: sql<string>`COALESCE(${attrTr.name}, ${attrAz.name}, ${attributes.code}::text)`,
      optionId: productAttributeValues.optionId,
      number: sql<string | null>`${productAttributeValues.valueNumber}::text`,
      bool: productAttributeValues.valueBoolean,
      position: attributes.position,
    })
    .from(productAttributeValues)
    .innerJoin(attributes, eq(attributes.id, productAttributeValues.attributeId))
    .leftJoin(attrTr, and(eq(attrTr.attributeId, attributes.id), eq(attrTr.locale, locale)))
    .leftJoin(attrAz, and(eq(attrAz.attributeId, attributes.id), eq(attrAz.locale, 'az')))
    .where(
      and(
        eq(productAttributeValues.productId, productId),
        eq(attributes.showOnPdp, true),
        sql`${productAttributeValues.variantId} IS NULL`,
      ),
    )
    .orderBy(asc(attributes.position), asc(attributes.code));
  if (rows.length === 0) return [];
  const optionIds = rows.flatMap((r) => (r.optionId ? [r.optionId] : []));
  const valueIds = rows.map((r) => r.valueId);
  const [opts, texts] = await Promise.all([
    optionIds.length
      ? db
          .select({
            id: attributeOptions.id,
            code: sql<string>`${attributeOptions.code}::text`,
            locale: attributeOptionTranslations.locale,
            label: attributeOptionTranslations.label,
          })
          .from(attributeOptions)
          .leftJoin(
            attributeOptionTranslations,
            eq(attributeOptionTranslations.optionId, attributeOptions.id),
          )
          .where(inArray(attributeOptions.id, optionIds))
          .orderBy(asc(attributeOptions.position))
      : Promise.resolve([]),
    db
      .select()
      .from(productAttributeValueTexts)
      .where(inArray(productAttributeValueTexts.valueId, valueIds)),
  ]);
  const labelOf = (optionId: string) => {
    const hits = opts.filter((o) => o.id === optionId);
    const code = hits[0]?.code ?? '';
    const label =
      hits.find((o) => o.locale === locale)?.label ?? hits.find((o) => o.locale === 'az')?.label;
    return { code, label: label ?? code };
  };
  const out = new Map<string, PublicAttribute & { options?: { code: string; label: string }[] }>();
  for (const r of rows) {
    const type = r.type as PublicAttribute['type'];
    const existing = out.get(r.attributeId);
    if (r.optionId) {
      const o = labelOf(r.optionId);
      if (existing?.options) existing.options.push(o);
      else out.set(r.attributeId, { code: r.code, name: r.name, type, options: [o] });
    } else if (type === 'number' && r.number !== null) {
      out.set(r.attributeId, { code: r.code, name: r.name, type, number: Number(r.number) });
    } else if (type === 'boolean' && r.bool !== null) {
      out.set(r.attributeId, { code: r.code, name: r.name, type, boolean: r.bool });
    } else if (type === 'text') {
      const t = texts.filter((x) => x.valueId === r.valueId);
      const text =
        t.find((x) => x.locale === locale)?.text ?? t.find((x) => x.locale === 'az')?.text;
      if (text !== undefined) out.set(r.attributeId, { code: r.code, name: r.name, type, text });
    }
  }
  return [...out.values()];
}
