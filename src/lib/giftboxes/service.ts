import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  giftBoxComponents,
  giftBoxCompositions,
  inventoryItems,
  packagingOptionTranslations,
  packagingOptions,
  productTranslations,
  productVariants,
  products,
} from '@/db/schema';
import type { ProductPatchBody, VariantCreateBody } from '@/contracts/catalog-products';
import type { Page } from '@/contracts/staff-admin';
import { writeAudit } from '@/server/audit';
import {
  createVariant,
  deleteProduct,
  getProduct,
  listProducts,
  transitionProduct,
  updateProduct,
  updateVariant,
  type ProductTransition,
  type PublishGate,
} from '@/server/catalog';
import { fieldError, isForeignKeyViolation } from '@/server/catalog/shared';
import type { Db, StaffPrincipal } from '@/server/context';
import { AppError, pgViolation } from '@/server/shared';
import type { AuthRequest } from '@/server/staff';
import type {
  GiftBoxComponentDto,
  GiftBoxComponentInput,
  GiftBoxCompositionDto,
  GiftBoxCreateBody,
  GiftBoxDto,
  GiftBoxListItemDto,
  GiftBoxListQuery,
  GiftBoxPackagingDto,
  GiftBoxPatchBody,
} from './contract';

type ProductRow = typeof products.$inferSelect;

const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The gift box was changed by someone else.');
const problem = (pointer: string, code: string, message: string) => ({ pointer, code, message });

// ---- availability and reads ------------------------------------------------------------------

/**
 * Units of the box that can be assembled now: the minimum over `floor(available / quantity)` of
 * every component and the packaging available (domain formula). Null without packaging or components.
 */
export function availableUnitsOf(composition: GiftBoxCompositionDto): number | null {
  if (!composition.packaging || composition.components.length === 0) return null;
  const perComponent = composition.components.map((c) => Math.floor(c.available / c.quantity));
  return Math.max(0, Math.min(composition.packaging.available, ...perComponent));
}

/** Compositions of the given boxes (two queries, any number of boxes). */
async function readCompositions(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, GiftBoxCompositionDto>> {
  const result = new Map<string, GiftBoxCompositionDto>();
  if (ids.length === 0) return result;
  const pt = alias(productTranslations, 'gb_component_name');
  const [packaging, components] = await Promise.all([
    db
      .select({
        productId: giftBoxCompositions.productId,
        id: packagingOptions.id,
        sku: sql<string>`${packagingOptions.sku}::text`,
        status: packagingOptions.status,
        name: packagingOptionTranslations.name,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(giftBoxCompositions)
      .innerJoin(packagingOptions, eq(packagingOptions.id, giftBoxCompositions.packagingOptionId))
      .leftJoin(
        packagingOptionTranslations,
        and(
          eq(packagingOptionTranslations.packagingOptionId, packagingOptions.id),
          eq(packagingOptionTranslations.locale, 'az'),
        ),
      )
      .leftJoin(inventoryItems, eq(inventoryItems.packagingOptionId, packagingOptions.id))
      .where(inArray(giftBoxCompositions.productId, [...ids])),
    db
      .select({
        id: giftBoxComponents.id,
        boxId: giftBoxComponents.productId,
        variantId: giftBoxComponents.variantId,
        quantity: giftBoxComponents.quantity,
        sku: sql<string>`${productVariants.sku}::text`,
        productId: products.id,
        productStatus: products.status,
        name: pt.name,
        available: sql<number | null>`${inventoryItems.available}`,
      })
      .from(giftBoxComponents)
      .innerJoin(productVariants, eq(productVariants.id, giftBoxComponents.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .leftJoin(pt, and(eq(pt.productId, products.id), eq(pt.locale, 'az')))
      .leftJoin(inventoryItems, eq(inventoryItems.variantId, giftBoxComponents.variantId))
      .where(inArray(giftBoxComponents.productId, [...ids]))
      .orderBy(asc(giftBoxComponents.id)),
  ]);
  for (const id of ids) {
    const p = packaging.find((x) => x.productId === id);
    const pkg: GiftBoxPackagingDto | null = p
      ? { id: p.id, sku: p.sku, status: p.status, name: p.name, available: p.available ?? 0 }
      : null;
    result.set(id, {
      packaging: pkg,
      components: components
        .filter((c) => c.boxId === id)
        .map((c): GiftBoxComponentDto => ({
          id: c.id,
          variantId: c.variantId,
          productId: c.productId,
          sku: c.sku,
          name: c.name,
          productStatus: c.productStatus,
          quantity: c.quantity,
          available: c.available ?? 0,
        })),
    });
  }
  return result;
}

export async function getGiftBox(db: Db, id: string): Promise<GiftBoxDto | null> {
  const product = await getProduct(db, id);
  if (!product || product.kind !== 'gift_box') return null;
  const composition = (await readCompositions(db, [id])).get(id) ?? {
    packaging: null,
    components: [],
  };
  return { ...product, composition, availableUnits: availableUnitsOf(composition) };
}

export async function listGiftBoxes(
  db: Db,
  cursorKey: Uint8Array,
  query: GiftBoxListQuery,
): Promise<Page<GiftBoxListItemDto>> {
  const page = await listProducts(db, cursorKey, { ...query, kind: 'gift_box' });
  const compositions = await readCompositions(
    db,
    page.items.map((i) => i.id),
  );
  return {
    items: page.items.map((item): GiftBoxListItemDto => {
      const c = compositions.get(item.id);
      return {
        ...item,
        componentCount: c?.components.length ?? 0,
        availableUnits: c ? availableUnitsOf(c) : null,
      };
    }),
    nextCursor: page.nextCursor,
  };
}

// ---- validation ------------------------------------------------------------------------------

async function assertPackaging(tx: Db, id: string, requireActive: boolean): Promise<void> {
  const [row] = await tx
    .select({ status: packagingOptions.status })
    .from(packagingOptions)
    .where(eq(packagingOptions.id, id));
  if (!row) {
    throw fieldError(
      '/body/packagingOptionId',
      'unknown-packaging',
      'The packaging option does not exist.',
    );
  }
  if (row.status === 'archived' || (requireActive && row.status !== 'active')) {
    throw fieldError(
      '/body/packagingOptionId',
      'packaging-not-active',
      'The packaging option is not active.',
    );
  }
}

/**
 * Components must be variants of standard products (no nested boxes). A variant newly added to the
 * box must also be an active variant of a published product; variants already in the box are kept
 * even if their product was unpublished later.
 */
async function assertComponents(
  tx: Db,
  inputs: readonly GiftBoxComponentInput[],
  existing: ReadonlySet<string>,
): Promise<void> {
  if (inputs.length === 0) return;
  const rows = await tx
    .select({
      id: productVariants.id,
      status: productVariants.status,
      kind: products.kind,
      productStatus: products.status,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      inArray(
        productVariants.id,
        inputs.map((c) => c.variantId),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const [i, input] of inputs.entries()) {
    const pointer = `/body/components/${i}/variantId`;
    const row = byId.get(input.variantId);
    if (!row) throw fieldError(pointer, 'unknown-variant', 'The variant does not exist.');
    if (row.kind !== 'standard') {
      throw fieldError(pointer, 'nested-box', 'A gift box cannot contain another gift box.');
    }
    if (
      !existing.has(input.variantId) &&
      (row.productStatus !== 'published' || row.status !== 'active')
    ) {
      throw fieldError(
        pointer,
        'component-not-published',
        'A component must be an active variant of a published product.',
      );
    }
  }
}

function mapConstraint(error: unknown): AppError | undefined {
  const v = pgViolation(error);
  if (!v) return undefined;
  if (v.code === '23505' && v.constraint === 'gift_box_components_product_variant_uq') {
    return fieldError('/body/components', 'duplicate-component', 'A component appears twice.');
  }
  if (isForeignKeyViolation(error, 'gift_box_components_variant_fk')) {
    return fieldError(
      '/body/components',
      'nested-box',
      'A gift box cannot contain another gift box.',
    );
  }
  if (isForeignKeyViolation(error, 'gift_box_compositions_packaging_option_id_fk')) {
    return fieldError(
      '/body/packagingOptionId',
      'unknown-packaging',
      'The packaging option does not exist.',
    );
  }
  return undefined;
}

// ---- helpers ---------------------------------------------------------------------------------

async function lockBox(tx: Db, id: string): Promise<ProductRow> {
  const [row] = await tx
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.kind, 'gift_box')))
    .for('update');
  if (!row) throw notFound();
  return row;
}

async function versionOf(tx: Db, id: string): Promise<number> {
  const [row] = await tx
    .select({ version: products.version })
    .from(products)
    .where(eq(products.id, id));
  if (!row) throw notFound();
  return row.version;
}

/** A composition change is a product change: bump the product ETag. */
const touch = (tx: Db, id: string) =>
  tx
    .update(products)
    .set({ updatedAt: sql`now()` })
    .where(eq(products.id, id));

async function snapshotOf(tx: Db, id: string) {
  const [comp] = await tx
    .select({ packagingOptionId: giftBoxCompositions.packagingOptionId })
    .from(giftBoxCompositions)
    .where(eq(giftBoxCompositions.productId, id));
  const rows = await tx
    .select({ variantId: giftBoxComponents.variantId, quantity: giftBoxComponents.quantity })
    .from(giftBoxComponents)
    .where(eq(giftBoxComponents.productId, id))
    .orderBy(asc(giftBoxComponents.variantId));
  const [variant] = await tx
    .select({
      sku: sql<string>`${productVariants.sku}::text`,
      priceMinor: productVariants.priceMinor,
      compareAtMinor: productVariants.compareAtMinor,
    })
    .from(productVariants)
    .where(eq(productVariants.productId, id));
  return {
    packagingOptionId: comp?.packagingOptionId ?? null,
    components: rows,
    sku: variant?.sku ?? null,
    priceMinor: variant?.priceMinor ?? null,
    compareAtMinor: variant?.compareAtMinor ?? null,
  };
}

/** Replace-set: removes components not listed, updates changed quantities, inserts new ones. */
async function setComponents(
  tx: Db,
  id: string,
  inputs: readonly GiftBoxComponentInput[],
): Promise<void> {
  const current = await tx
    .select({ variantId: giftBoxComponents.variantId, quantity: giftBoxComponents.quantity })
    .from(giftBoxComponents)
    .where(eq(giftBoxComponents.productId, id));
  const wanted = new Map(inputs.map((c) => [c.variantId, c.quantity]));
  const have = new Map(current.map((c) => [c.variantId, c.quantity]));
  const drop = [...have.keys()].filter((v) => !wanted.has(v));
  if (drop.length > 0) {
    await tx
      .delete(giftBoxComponents)
      .where(and(eq(giftBoxComponents.productId, id), inArray(giftBoxComponents.variantId, drop)));
  }
  for (const [variantId, quantity] of wanted) {
    const prev = have.get(variantId);
    if (prev === undefined) {
      await tx.insert(giftBoxComponents).values({ productId: id, variantId, quantity });
    } else if (prev !== quantity) {
      await tx
        .update(giftBoxComponents)
        .set({ quantity })
        .where(
          and(eq(giftBoxComponents.productId, id), eq(giftBoxComponents.variantId, variantId)),
        );
    }
  }
}

/** The product-level part of a box body, as the shared product patch (undefined when empty). */
function productPatchOf(
  body: Pick<
    GiftBoxPatchBody,
    'translations' | 'brandId' | 'categoryIds' | 'primaryCategoryId' | 'featured' | 'media'
  >,
): ProductPatchBody | undefined {
  const patch: ProductPatchBody = {
    ...(body.translations !== undefined ? { translations: body.translations } : {}),
    ...(body.brandId !== undefined ? { brandId: body.brandId } : {}),
    ...(body.categoryIds !== undefined ? { categoryIds: body.categoryIds } : {}),
    ...(body.primaryCategoryId !== undefined ? { primaryCategoryId: body.primaryCategoryId } : {}),
    ...(body.featured !== undefined ? { featured: body.featured } : {}),
    ...(body.media !== undefined ? { media: body.media } : {}),
  };
  return Object.keys(patch).length > 0 ? patch : undefined;
}

// ---- create ----------------------------------------------------------------------------------

/**
 * Creates a draft box in one transaction: the `gift_box` product row, its translations, categories
 * and media (through the shared product update), the single priced variant, the composition and the
 * components. Returns the product id.
 */
export async function createGiftBox(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  gate: PublishGate,
  body: GiftBoxCreateBody,
): Promise<string> {
  const comps = body.components ?? [];
  try {
    return await db.transaction(async (tx) => {
      await assertPackaging(tx, body.packagingOptionId, false);
      await assertComponents(tx, comps, new Set());
      const [row] = await tx
        .insert(products)
        .values({ kind: 'gift_box', status: 'draft', soldSeparately: true, boxEligible: false })
        .returning();
      if (!row) throw new Error('gift box insert returned no row');
      const patch = productPatchOf({
        translations: {
          az: body.translations.az,
          ...(body.translations.en ? { en: body.translations.en } : {}),
        },
        ...(body.brandId !== undefined ? { brandId: body.brandId } : {}),
        ...(body.categoryIds !== undefined ? { categoryIds: body.categoryIds } : {}),
        ...(body.primaryCategoryId !== undefined
          ? { primaryCategoryId: body.primaryCategoryId }
          : {}),
        ...(body.featured !== undefined ? { featured: body.featured } : {}),
        ...(body.media !== undefined ? { media: body.media } : {}),
      });
      if (!patch) throw new Error('unreachable: translations are required');
      await updateProduct(tx, req, actor, row.id, row.version, patch, gate);
      const variant: VariantCreateBody = {
        sku: body.sku,
        priceMinor: body.priceMinor,
        ...(body.compareAtMinor !== undefined ? { compareAtMinor: body.compareAtMinor } : {}),
      };
      await createVariant(tx, req, actor, row.id, await versionOf(tx, row.id), variant);
      await tx
        .insert(giftBoxCompositions)
        .values({ productId: row.id, packagingOptionId: body.packagingOptionId });
      if (comps.length > 0) await setComponents(tx, row.id, comps);
      await touch(tx, row.id);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'gift_box.create',
        entityType: 'gift_box',
        entityId: row.id,
        after: await snapshotOf(tx, row.id),
        request: req,
      });
      return row.id;
    });
  } catch (error) {
    throw mapConstraint(error) ?? error;
  }
}

// ---- update ----------------------------------------------------------------------------------

/**
 * PATCH with `If-Match` = product version. Applies packaging, components, price/SKU (variant) and
 * the shared product fields in one transaction. A published box keeps >= 1 component and an
 * active packaging option.
 */
export async function updateGiftBox(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  gate: PublishGate,
  id: string,
  expectedVersion: number,
  patch: GiftBoxPatchBody,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const row = await lockBox(tx, id);
      if (row.version !== expectedVersion) throw stale();
      const before = await snapshotOf(tx, id);
      const published = row.status === 'published';

      if (patch.packagingOptionId !== undefined) {
        await assertPackaging(tx, patch.packagingOptionId, published);
        await tx
          .update(giftBoxCompositions)
          .set({ packagingOptionId: patch.packagingOptionId, updatedAt: sql`now()` })
          .where(eq(giftBoxCompositions.productId, id));
      }
      if (patch.components !== undefined) {
        if (published && patch.components.length === 0) {
          throw fieldError(
            '/body/components',
            'components-required',
            'A published gift box needs at least one component.',
          );
        }
        await assertComponents(
          tx,
          patch.components,
          new Set(before.components.map((c) => c.variantId)),
        );
        await setComponents(tx, id, patch.components);
      }

      const variantPatch = {
        ...(patch.sku !== undefined ? { sku: patch.sku } : {}),
        ...(patch.priceMinor !== undefined ? { priceMinor: patch.priceMinor } : {}),
        ...(patch.compareAtMinor !== undefined ? { compareAtMinor: patch.compareAtMinor } : {}),
      };
      if (Object.keys(variantPatch).length > 0) {
        const [variant] = await tx
          .select({ id: productVariants.id, version: productVariants.version })
          .from(productVariants)
          .where(eq(productVariants.productId, id));
        if (!variant) throw notFound();
        await updateVariant(tx, req, actor, id, variant.id, variant.version, variantPatch);
      }

      const productPatch = productPatchOf(patch);
      if (productPatch) {
        await updateProduct(tx, req, actor, id, await versionOf(tx, id), productPatch, gate);
      } else {
        await touch(tx, id);
      }

      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'gift_box.update',
        entityType: 'gift_box',
        entityId: id,
        before,
        after: await snapshotOf(tx, id),
        request: req,
      });
    });
  } catch (error) {
    throw mapConstraint(error) ?? error;
  }
}

// ---- delete and lifecycle --------------------------------------------------------------------

/** Draft only (a published box is archived); the composition goes with the product. */
export async function deleteGiftBox(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockBox(tx, id);
    await deleteProduct(tx, req, actor, id, expectedVersion);
  });
}

/** Unmet gift-box publish requirements (the commit-time guard stays the backstop). */
async function publishProblems(tx: Db, id: string) {
  const problems: { pointer: string; code: string; message: string }[] = [];
  const composition = (await readCompositions(tx, [id])).get(id);
  if (composition?.packaging?.status !== 'active') {
    problems.push(
      problem('/composition/packaging', 'packaging-not-active', 'Aktiv qablaşdırma seçilməlidir.'),
    );
  }
  if (!composition || composition.components.length === 0) {
    problems.push(
      problem(
        '/composition/components',
        'components-required',
        'Ən azı bir tərkib hissəsi lazımdır.',
      ),
    );
  } else if (composition.components.some((c) => c.productStatus !== 'published')) {
    problems.push(
      problem(
        '/composition/components',
        'component-not-published',
        'Bütün tərkib hissələri dərc olunmuş məhsul olmalıdır.',
      ),
    );
  }
  return problems;
}

/**
 * publish / unpublish / archive of a box. Publishing first checks the box rules, then runs the
 * shared product transition (name, slug, primary category, price variant, image).
 */
export async function transitionGiftBox(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  action: ProductTransition,
): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockBox(tx, id);
    if (row.version !== expectedVersion) throw stale();
    if (action === 'publish' && row.status !== 'published') {
      const problems = await publishProblems(tx, id);
      if (problems.length > 0) {
        throw new AppError(
          'validation',
          'The gift box does not meet the publish requirements.',
          problems,
        );
      }
    }
    await transitionProduct(tx, req, actor, id, expectedVersion, action);
  });
}
