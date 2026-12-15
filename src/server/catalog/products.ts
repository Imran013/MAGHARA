import 'server-only';
import { and, asc, desc, eq, inArray, isNull, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  brands,
  categories,
  mediaAssetTranslations,
  mediaAssets,
  productCategories,
  productMedia,
  productTranslations,
  productVariants,
  products,
  slugRedirects,
} from '@/db/schema';
import type {
  ProductCreateBody,
  ProductDto,
  ProductKind,
  ProductListItemDto,
  ProductListQuery,
  ProductPatchBody,
  ProductStatus,
} from '@/contracts/catalog-products';
import type { TranslationDto } from '@/contracts/catalog-admin-common';
import type { Locale } from '@/contracts/locales';
import { DEFAULT_ADMIN_PAGE, type Page } from '@/contracts/staff-admin';
import { pickAllowed, writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { buildSearchDocument } from '../search';
import {
  AppError,
  escapeLike,
  pgViolation,
  sanitizeText,
  signCursor,
  verifyCursor,
} from '../shared';
import type { AuthRequest } from '../staff';
import { readProductValues, replaceProductValues } from './product-values';
import {
  fieldError,
  inUse,
  isForeignKeyViolation,
  mapCatalogConstraint,
  resolveSlug,
  slugTaken,
  type PublishGate,
} from './shared';
import { clearEmptyStock, readVariants, variantIdsOf } from './variants';

type TrRow = typeof productTranslations.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type LocalePatch = NonNullable<NonNullable<ProductPatchBody['translations']>['az']>;

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The product was changed by someone else.');
const clean = (v: string) => sanitizeText(v).trim();
const cleanMulti = (v: string) => sanitizeText(v, { multiline: true }).trim();
const badCursor = () =>
  new AppError('validation', 'Request validation failed.', [
    { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
  ]);

interface Effective {
  readonly isRestricted: boolean;
  readonly salesEnabled: boolean;
}

const toTranslationDto = (r: TrRow): TranslationDto => ({
  name: r.name,
  slug: r.slug,
  description: r.description,
  seoTitle: r.seoTitle,
  seoDescription: r.seoDescription,
});

/** Effective flags of a product from `product_age_effective_v` (its categories, the global switch). */
async function readEffective(db: Db, productId: string): Promise<Effective> {
  const [row] = await db
    .select({
      isRestricted: sql<boolean>`is_restricted`,
      salesEnabled: sql<boolean>`sales_enabled`,
    })
    .from(sql`product_age_effective_v`)
    .where(sql`product_id = ${productId}`);
  return row ?? { isRestricted: false, salesEnabled: true };
}

// ---- reads -----------------------------------------------------------------------------------

async function categoryIdsOf(db: Db, productId: string): Promise<string[]> {
  const rows = await db
    .select({ id: productCategories.categoryId })
    .from(productCategories)
    .where(eq(productCategories.productId, productId));
  return rows.map((r) => r.id).sort();
}

async function mediaOf(db: Db, productId: string) {
  return db
    .select({ mediaId: productMedia.mediaId, position: productMedia.position })
    .from(productMedia)
    .where(eq(productMedia.productId, productId))
    .orderBy(asc(productMedia.position), asc(productMedia.mediaId));
}

export async function getProduct(db: Db, id: string): Promise<ProductDto | null> {
  const [row] = await db.select().from(products).where(eq(products.id, id));
  if (!row) return null;
  const [trs, categoryIds, media, attributeValues, variants, effective] = await Promise.all([
    db.select().from(productTranslations).where(eq(productTranslations.productId, id)),
    categoryIdsOf(db, id),
    mediaOf(db, id),
    readProductValues(db, id),
    readVariants(db, id),
    readEffective(db, id),
  ]);
  const az = trs.find((t) => t.locale === 'az');
  const en = trs.find((t) => t.locale === 'en');
  return {
    id: row.id,
    kind: row.kind as ProductKind,
    status: row.status as ProductStatus,
    primaryCategoryId: row.primaryCategoryId,
    categoryIds,
    brandId: row.brandId,
    boxEligible: row.boxEligible,
    soldSeparately: row.soldSeparately,
    featured: row.featured,
    publishedAt: row.publishedAt ? iso(row.publishedAt) : null,
    priceFromMinor: row.priceFromMinor,
    priceToMinor: row.priceToMinor,
    translations: { az: az ? toTranslationDto(az) : null, en: en ? toTranslationDto(en) : null },
    media,
    attributeValues,
    variants,
    effective,
    version: row.version,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** Admin product list: keyset pagination over `-updatedAt` (default) or the normalised az name. */
export async function listProducts(
  db: Db,
  cursorKey: Uint8Array,
  query: ProductListQuery,
): Promise<Page<ProductListItemDto>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const sort = query.sort ?? '-updatedAt';
  const az = alias(productTranslations, 'pt_az');
  const en = alias(productTranslations, 'pt_en');
  const scope = `product-list:${JSON.stringify([
    sort,
    query.status ?? null,
    query.kind ?? null,
    query.categoryId ?? null,
    query.brandId ?? null,
    query.q ?? null,
    query.missingEn ?? null,
  ])}`;
  const sortKey = sql<string>`coalesce(${az.searchName}, '')`;
  const conds: ReturnType<typeof sql>[] = [];
  if (query.status) conds.push(eq(products.status, query.status));
  if (query.kind) conds.push(eq(products.kind, query.kind));
  if (query.brandId) conds.push(eq(products.brandId, query.brandId));
  if (query.categoryId) {
    conds.push(
      sql`EXISTS (SELECT 1 FROM ${productCategories} pc WHERE pc.product_id = ${products.id} AND pc.category_id = ${query.categoryId})`,
    );
  }
  if (query.missingEn !== undefined) {
    conds.push(query.missingEn ? isNull(en.productId) : isNotNull(en.productId));
  }
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    const match = or(
      sql`EXISTS (SELECT 1 FROM ${productTranslations} q WHERE q.product_id = ${products.id} AND q.name ILIKE ${pattern})`,
      sql`EXISTS (SELECT 1 FROM ${productVariants} qv WHERE qv.product_id = ${products.id} AND qv.sku::text ILIKE ${pattern})`,
    );
    if (match) conds.push(match);
  }
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [key, id] = v ?? [];
    if (key === undefined || id === undefined || v?.length !== 2 || !isUuid(id)) {
      throw badCursor();
    }
    conds.push(
      sort === 'name'
        ? sql`(${sortKey}, ${products.id}) > (${key}::text, ${id}::uuid)`
        : sql`(${products.updatedAt}, ${products.id}) < (${key}::timestamptz, ${id}::uuid)`,
    );
  }
  const rows = await db
    .select({
      p: products,
      updatedAtText: sql<string>`${products.updatedAt}::text`,
      azName: az.name,
      azSlug: az.slug,
      enName: en.name,
      enPresent: sql<boolean>`${en.productId} IS NOT NULL`,
      sortKey,
      variantCount: sql<number>`(SELECT count(*)::int FROM ${productVariants} v WHERE v.product_id = ${products.id})`,
    })
    .from(products)
    .leftJoin(az, and(eq(az.productId, products.id), eq(az.locale, 'az')))
    .leftJoin(en, and(eq(en.productId, products.id), eq(en.locale, 'en')))
    .where(and(...conds))
    .orderBy(
      ...(sort === 'name'
        ? [asc(sortKey), asc(products.id)]
        : [desc(products.updatedAt), desc(products.id)]),
    )
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r): ProductListItemDto => ({
      id: r.p.id,
      kind: r.p.kind as ProductKind,
      status: r.p.status as ProductStatus,
      name: r.azName ?? r.enName,
      slug: r.azSlug,
      hasEn: r.enPresent,
      brandId: r.p.brandId,
      primaryCategoryId: r.p.primaryCategoryId,
      priceFromMinor: r.p.priceFromMinor,
      priceToMinor: r.p.priceToMinor,
      variantCount: r.variantCount,
      version: r.p.version,
      updatedAt: iso(r.p.updatedAt),
    })),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [
            sort === 'name' ? last.sortKey : last.updatedAtText,
            last.p.id,
          ])
        : null,
  };
}

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ---- constraint mapping ----------------------------------------------------------------------

function mapProductConstraint(error: unknown, slugPointer?: string): AppError | undefined {
  const v = pgViolation(error);
  if (
    v?.code === '23505' &&
    (v.constraint === 'product_translations_locale_slug_uq' ||
      v.constraint === 'slug_registry_entity_type_slug_uq')
  ) {
    return slugTaken(slugPointer ?? '/body/translations/az/slug');
  }
  if (v?.code === '23514') {
    switch (v.constraint) {
      case 'products_publishable_ck':
        return new AppError(
          'invalid-state-transition',
          'The product does not meet the publish requirements.',
        );
      case 'product_media_keep_last_ck':
        return new AppError('conflict', 'A published product needs at least one image.', [
          {
            pointer: '/body/media',
            code: 'last-image',
            message: 'Dərc olunmuş məhsulun ən azı bir şəkli olmalıdır.',
          },
        ]);
      case 'products_sold_separately_or_box_eligible_ck':
        return fieldError(
          '/body/soldSeparately',
          'sold-separately-or-box-eligible',
          'A product must be sold separately or box eligible.',
        );
      case 'products_box_eligible_ck':
        return fieldError(
          '/body/boxEligible',
          'gift-box-not-box-eligible',
          'Only a standard product can be box eligible.',
        );
      case 'products_gift_box_sold_separately_ck':
        return fieldError(
          '/body/soldSeparately',
          'gift-box-sold-separately',
          'A gift box must be sold separately.',
        );
      case 'products_primary_category_ck':
        return fieldError(
          '/body/primaryCategoryId',
          'primary-category-required',
          'A published product needs a primary category.',
        );
      default:
        break;
    }
  }
  return undefined;
}

// ---- audit snapshot --------------------------------------------------------------------------

/** Audit snapshot: never contains `search_*` columns. */
async function snapshotOf(db: Db, row: ProductRow) {
  const [trs, categoryIds, media, attributeValues] = await Promise.all([
    db.select().from(productTranslations).where(eq(productTranslations.productId, row.id)),
    categoryIdsOf(db, row.id),
    mediaOf(db, row.id),
    readProductValues(db, row.id),
  ]);
  const az = trs.find((t) => t.locale === 'az');
  const en = trs.find((t) => t.locale === 'en');
  return {
    ...pickAllowed(row, [
      'kind',
      'status',
      'primaryCategoryId',
      'brandId',
      'boxEligible',
      'soldSeparately',
      'featured',
    ] as const),
    categoryIds,
    mediaIds: media.map((m) => m.mediaId),
    attributeValues,
    translations: {
      az: az ? toTranslationDto(az) : null,
      en: en ? toTranslationDto(en) : null,
    },
  };
}

// ---- validation helpers ----------------------------------------------------------------------

async function assertCategoriesExist(tx: Db, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(inArray(categories.id, [...ids]));
  if (rows.length !== new Set(ids).size) {
    throw fieldError('/body/categoryIds', 'unknown-category', 'A category does not exist.');
  }
}

async function assertBrandExists(tx: Db, brandId: string): Promise<void> {
  const [row] = await tx.select({ id: brands.id }).from(brands).where(eq(brands.id, brandId));
  if (!row) throw fieldError('/body/brandId', 'unknown-brand', 'The brand does not exist.');
}

async function assertMediaExist(tx: Db, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const rows = await tx
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(inArray(mediaAssets.id, [...ids]));
  if (rows.length !== new Set(ids).size) {
    throw fieldError('/body/media', 'unknown-media', 'A media asset does not exist.');
  }
}

function assertPrimary(
  categoryIds: readonly string[],
  primary: string | null,
  status: string,
): void {
  if (primary !== null && !categoryIds.includes(primary)) {
    throw fieldError(
      '/body/primaryCategoryId',
      'primary-not-in-categories',
      'The primary category must be one of the product categories.',
    );
  }
  if (status !== 'draft' && primary === null) {
    throw fieldError(
      '/body/primaryCategoryId',
      'primary-category-required',
      'A published product needs a primary category.',
    );
  }
}

// ---- translations ----------------------------------------------------------------------------

/** Inserts or updates one locale. `existing` undefined means a new row (name required). */
async function writeLocale(
  tx: Db,
  productId: string,
  locale: Locale,
  existing: TrRow | undefined,
  patch: LocalePatch,
  published: boolean,
): Promise<void> {
  const base = `/body/translations/${locale}`;
  if (!existing && patch.name === undefined) {
    throw fieldError(`${base}/name`, 'required', 'A name is required for a new translation.');
  }
  const name = clean(patch.name ?? existing?.name ?? '');
  const slug =
    existing && patch.slug === undefined
      ? existing.slug
      : resolveSlug(patch.slug, name, `${base}/slug`);
  if (published && locale === 'az' && existing && existing.slug !== slug) {
    throw fieldError(
      `${base}/slug`,
      'slug-locked',
      'The az slug of a published product cannot be changed.',
    );
  }
  const pick = <T>(next: T | null | undefined, prev: T | null | undefined): T | null =>
    next === undefined ? (prev ?? null) : next;
  const description = pick(patch.description, existing?.description);
  const seoTitle = pick(patch.seoTitle, existing?.seoTitle);
  const seoDescription = pick(patch.seoDescription, existing?.seoDescription);
  const values = {
    name,
    slug,
    description: description === null ? null : cleanMulti(description),
    seoTitle: seoTitle === null ? null : clean(seoTitle),
    seoDescription: seoDescription === null ? null : clean(seoDescription),
    searchName: buildSearchDocument({ locale, name }).searchName,
  };
  try {
    if (existing) {
      await tx
        .update(productTranslations)
        .set(values)
        .where(
          and(eq(productTranslations.productId, productId), eq(productTranslations.locale, locale)),
        );
      // The DB reclaims a same-entity redirect for the new slug (A -> B -> A leaves none).
      if (existing.slug !== slug) await retireSlug(tx, productId, locale, existing.slug);
    } else {
      await tx.insert(productTranslations).values({ productId, locale, ...values });
    }
  } catch (error) {
    throw mapProductConstraint(error, `${base}/slug`) ?? error;
  }
}

/** Keeps a retired slug claimed: a permanent redirect to the live product (schema 5.2). */
const retireSlug = (tx: Db, productId: string, locale: Locale, oldSlug: string) =>
  tx
    .insert(slugRedirects)
    .values({ entityType: 'product', locale, oldSlug, productId })
    .onConflictDoNothing();

// ---- create ----------------------------------------------------------------------------------

export async function createProduct(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: ProductCreateBody,
): Promise<string> {
  if (body.kind === 'gift_box') {
    // M4 owns gift boxes (/admin/gift-boxes), plan decision D6.
    throw fieldError('/body/kind', 'gift-box-unsupported', 'Gift boxes are not created here yet.');
  }
  const categoryIds = body.categoryIds ?? [];
  const primary = body.primaryCategoryId ?? null;
  try {
    return await db.transaction(async (tx) => {
      assertPrimary(categoryIds, primary, 'draft');
      await assertCategoriesExist(tx, categoryIds);
      if (body.brandId) await assertBrandExists(tx, body.brandId);
      if (body.media) await assertMediaExist(tx, body.media);
      const [row] = await tx
        .insert(products)
        .values({
          kind: 'standard',
          status: 'draft',
          // Set after the membership rows exist is unnecessary: the FK is deferred to commit.
          primaryCategoryId: primary,
          brandId: body.brandId ?? null,
          boxEligible: body.boxEligible ?? false,
          soldSeparately: body.soldSeparately ?? true,
          featured: body.featured ?? false,
        })
        .returning();
      if (!row) throw new Error('product insert returned no row');
      await writeLocale(tx, row.id, 'az', undefined, body.translations.az, false);
      if (body.translations.en) {
        await writeLocale(tx, row.id, 'en', undefined, body.translations.en, false);
      }
      if (categoryIds.length > 0) {
        await tx
          .insert(productCategories)
          .values(categoryIds.map((categoryId) => ({ productId: row.id, categoryId })));
      }
      if (body.media && body.media.length > 0) {
        await tx
          .insert(productMedia)
          .values(
            body.media.map((mediaId, position) => ({ productId: row.id, mediaId, position })),
          );
      }
      if (body.attributeValues) await replaceProductValues(tx, row.id, body.attributeValues);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'product.create',
        entityType: 'product',
        entityId: row.id,
        after: await snapshotOf(tx, row),
        request: req,
      });
      return row.id;
    });
  } catch (error) {
    throw mapProductConstraint(error) ?? mapCatalogConstraint(error) ?? error;
  }
}

// ---- update ----------------------------------------------------------------------------------

/**
 * PATCH with replace-set semantics for categories, media and attribute values. When the product
 * goes from effectively restricted to not restricted (or gains effective sales), `gate.requireStepUp`
 * runs inside the transaction after the change is applied; its throw rolls everything back.
 */
export async function updateProduct(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: ProductPatchBody,
  gate: PublishGate,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(products).where(eq(products.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const before = await snapshotOf(tx, row);
      const trs = await tx
        .select()
        .from(productTranslations)
        .where(eq(productTranslations.productId, id));

      const categoriesChange =
        patch.categoryIds !== undefined || patch.primaryCategoryId !== undefined;
      const effectiveBefore = categoriesChange ? await readEffective(tx, id) : null;

      const currentIds = before.categoryIds;
      const nextIds = patch.categoryIds ?? currentIds;
      const nextPrimary =
        patch.primaryCategoryId === undefined ? row.primaryCategoryId : patch.primaryCategoryId;
      assertPrimary(nextIds, nextPrimary, row.status);
      if (patch.categoryIds) await assertCategoriesExist(tx, nextIds);
      if (patch.brandId) await assertBrandExists(tx, patch.brandId);
      if (patch.media) await assertMediaExist(tx, patch.media);

      await tx
        .update(products)
        .set({
          primaryCategoryId: nextPrimary,
          brandId: patch.brandId === undefined ? row.brandId : patch.brandId,
          boxEligible: patch.boxEligible ?? row.boxEligible,
          soldSeparately: patch.soldSeparately ?? row.soldSeparately,
          featured: patch.featured ?? row.featured,
          // Always touch the row so side-table edits also bump the version.
          updatedAt: sql`now()`,
        })
        .where(eq(products.id, id));

      if (patch.categoryIds) {
        const drop = currentIds.filter((c) => !nextIds.includes(c));
        const add = nextIds.filter((c) => !currentIds.includes(c));
        if (add.length > 0) {
          await tx
            .insert(productCategories)
            .values(add.map((categoryId) => ({ productId: id, categoryId })));
        }
        if (drop.length > 0) {
          await tx
            .delete(productCategories)
            .where(
              and(eq(productCategories.productId, id), inArray(productCategories.categoryId, drop)),
            );
        }
      }

      const published = row.status === 'published';
      const tr = patch.translations;
      if (tr?.az) {
        await writeLocale(
          tx,
          id,
          'az',
          trs.find((t) => t.locale === 'az'),
          tr.az,
          published,
        );
      }
      if (tr?.en) {
        await writeLocale(
          tx,
          id,
          'en',
          trs.find((t) => t.locale === 'en'),
          tr.en,
          published,
        );
      }
      if (tr?.en === null) {
        const existing = trs.find((t) => t.locale === 'en');
        if (existing) {
          await tx
            .delete(productTranslations)
            .where(
              and(eq(productTranslations.productId, id), eq(productTranslations.locale, 'en')),
            );
          // The slug stays claimed in the registry and redirects to the live product.
          await retireSlug(tx, id, 'en', existing.slug);
        }
      }

      if (patch.media) await replaceMedia(tx, id, patch.media);
      if (patch.attributeValues) await replaceProductValues(tx, id, patch.attributeValues);

      let usedPublish = false;
      let metadata: Record<string, unknown> | undefined;
      if (effectiveBefore) {
        const effectiveAfter = await readEffective(tx, id);
        const lost = effectiveBefore.isRestricted && !effectiveAfter.isRestricted;
        // Gaining effective sales on a still-restricted product is as sensitive as losing the flag.
        const salesGained =
          effectiveBefore.isRestricted &&
          effectiveAfter.isRestricted &&
          !effectiveBefore.salesEnabled &&
          effectiveAfter.salesEnabled;
        if (lost || salesGained) {
          gate.requireStepUp();
          usedPublish = true;
        }
        metadata = { effectiveBefore, effectiveAfter };
      }

      const [after] = await tx.select().from(products).where(eq(products.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: usedPublish ? 'catalog.publish' : 'catalog.write',
        action: 'product.update',
        entityType: 'product',
        entityId: id,
        before,
        after: await snapshotOf(tx, after ?? row),
        ...(metadata ? { metadata } : {}),
        request: req,
      });
    });
  } catch (error) {
    throw mapProductConstraint(error) ?? mapCatalogConstraint(error) ?? error;
  }
}

/**
 * Sets the ordered media list. New rows are inserted before removed ones are deleted so the
 * "last image of a published product" trigger sees the final set, not an empty one.
 */
async function replaceMedia(tx: Db, productId: string, mediaIds: readonly string[]): Promise<void> {
  const current = await mediaOf(tx, productId);
  const have = new Map(current.map((m) => [m.mediaId, m.position]));
  for (const [position, mediaId] of mediaIds.entries()) {
    const existing = have.get(mediaId);
    if (existing === undefined) {
      await tx.insert(productMedia).values({ productId, mediaId, position });
    } else if (existing !== position) {
      await tx
        .update(productMedia)
        .set({ position })
        .where(and(eq(productMedia.productId, productId), eq(productMedia.mediaId, mediaId)));
    }
  }
  const drop = current.map((m) => m.mediaId).filter((m) => !mediaIds.includes(m));
  if (drop.length > 0) {
    await tx
      .delete(productMedia)
      .where(and(eq(productMedia.productId, productId), inArray(productMedia.mediaId, drop)));
  }
}

// ---- delete ----------------------------------------------------------------------------------

/** Draft only. Untouched stock rows go with the variants; stock history answers 409 `in-use`. */
export async function deleteProduct(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(products).where(eq(products.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      if (row.status !== 'draft') {
        throw new AppError(
          'invalid-state-transition',
          'Only a draft product can be deleted; archive it instead.',
        );
      }
      const before = await snapshotOf(tx, row);
      await clearEmptyStock(tx, await variantIdsOf(tx, id));
      await tx.delete(products).where(eq(products.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'product.delete',
        entityType: 'product',
        entityId: id,
        before,
        request: req,
      });
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw inUse('The product has stock history and cannot be deleted; archive it instead.');
    }
    throw error;
  }
}

// ---- lifecycle -------------------------------------------------------------------------------

export type ProductTransition = 'publish' | 'unpublish' | 'archive';

const illegal = (from: string, action: ProductTransition) =>
  new AppError('invalid-state-transition', `A ${from} product cannot be ${action}ed.`);

const missing = (pointer: string, code: string, message: string) => ({ pointer, code, message });

/** One entry per unmet publish requirement (the commit-time guard stays the backstop). */
async function publishProblems(tx: Db, row: ProductRow) {
  const problems: { pointer: string; code: string; message: string }[] = [];
  const [az] = await tx
    .select({ name: productTranslations.name, slug: productTranslations.slug })
    .from(productTranslations)
    .where(and(eq(productTranslations.productId, row.id), eq(productTranslations.locale, 'az')));
  if (!az || az.name.trim() === '' || az.slug.trim() === '') {
    problems.push(
      missing('/translations/az', 'az-required', 'Azərbaycan dilində ad və slug tələb olunur.'),
    );
  }
  if (row.primaryCategoryId === null) {
    problems.push(
      missing('/primaryCategoryId', 'primary-category-required', 'Əsas kateqoriya seçilməlidir.'),
    );
  }
  const [active] = await tx
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(and(eq(productVariants.productId, row.id), eq(productVariants.status, 'active')))
    .limit(1);
  if (!active) {
    problems.push(
      missing('/variants', 'active-variant-required', 'Ən azı bir aktiv variant lazımdır.'),
    );
  }
  const [image] = await tx
    .select({ mediaId: productMedia.mediaId })
    .from(productMedia)
    .innerJoin(
      mediaAssetTranslations,
      and(
        eq(mediaAssetTranslations.assetId, productMedia.mediaId),
        eq(mediaAssetTranslations.locale, 'az'),
        sql`btrim(${mediaAssetTranslations.alt}) <> ''`,
      ),
    )
    .where(eq(productMedia.productId, row.id))
    .limit(1);
  if (!image) {
    problems.push(
      missing('/media', 'image-with-alt-required', 'Azərbaycan alt mətni olan şəkil lazımdır.'),
    );
  }
  return problems;
}

/** publish: draft|archived -> published; unpublish: published|archived -> draft; archive: any -> archived. */
export async function transitionProduct(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  action: ProductTransition,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(products).where(eq(products.id, id)).for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      let next: ProductStatus;
      if (action === 'publish') {
        if (row.status === 'published') throw illegal(row.status, action);
        const problems = await publishProblems(tx, row);
        if (problems.length > 0) {
          throw new AppError(
            'validation',
            'The product does not meet the publish requirements.',
            problems,
          );
        }
        next = 'published';
      } else if (action === 'unpublish') {
        if (row.status === 'draft') throw illegal(row.status, action);
        next = 'draft';
      } else {
        if (row.status === 'archived') throw illegal(row.status, action);
        if (row.primaryCategoryId === null) {
          // `products_primary_category_ck`: only a draft may lack a primary category.
          throw new AppError('validation', 'An archived product needs a primary category.', [
            missing(
              '/primaryCategoryId',
              'primary-category-required',
              'Əsas kateqoriya seçilməlidir.',
            ),
          ]);
        }
        next = 'archived';
      }
      await tx
        .update(products)
        .set({
          status: next,
          publishedAt:
            next === 'published' ? sql`now()` : next === 'draft' ? null : row.publishedAt,
          updatedAt: sql`now()`,
        })
        .where(eq(products.id, id));
      const [after] = await tx.select().from(products).where(eq(products.id, id));
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.publish',
        action: `product.${action}`,
        entityType: 'product',
        entityId: id,
        before: { status: row.status, publishedAt: row.publishedAt },
        after: { status: after?.status ?? next, publishedAt: after?.publishedAt ?? null },
        request: req,
      });
    });
  } catch (error) {
    throw mapProductConstraint(error) ?? error;
  }
}
