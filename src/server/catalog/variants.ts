import 'server-only';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { inventoryItems, productVariants, products } from '@/db/schema';
import type {
  VariantCreateBody,
  VariantDto,
  VariantPatchBody,
  VariantStatus,
} from '@/contracts/catalog-products';
import { pickAllowed, writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { createInventoryItem } from '../inventory';
import { AppError, isUniqueViolation, pgViolation } from '../shared';
import type { AuthRequest } from '../staff';
import { readAxisValues, replaceVariantAxis } from './product-values';
import { fieldError, inUse, isForeignKeyViolation } from './shared';

type VariantRow = typeof productVariants.$inferSelect;

const iso = (d: Date) => d.toISOString();
const notFound = () => new AppError('not-found', 'Not found.');
const stale = () => new AppError('version-mismatch', 'The variant was changed by someone else.');
const staleProduct = () =>
  new AppError('version-mismatch', 'The product was changed by someone else.');

const skuTaken = () =>
  new AppError('conflict', 'This SKU is already in use.', [
    { pointer: '/body/sku', code: 'sku-taken', message: 'Bu SKU artıq istifadə olunur.' },
  ]);

const lastActive = (pointer: string) =>
  new AppError('conflict', 'A published product needs at least one active variant.', [
    {
      pointer,
      code: 'last-active-variant',
      message: 'Dərc olunmuş məhsulun ən azı bir aktiv variantı olmalıdır.',
    },
  ]);

const compareAtTooLow = () =>
  fieldError(
    '/body/compareAtMinor',
    'compare-at-too-low',
    'The compare-at price must be higher than the price.',
  );

/** Audit snapshot of a variant (no search columns exist on variants). */
const snapshotOf = (row: VariantRow, axis: Readonly<Record<string, string>>) => ({
  ...pickAllowed(row, [
    'sku',
    'priceMinor',
    'compareAtMinor',
    'weightG',
    'position',
    'status',
  ] as const),
  axisValues: axis,
});

// ---- reads -----------------------------------------------------------------------------------

/** Variants of a product, ordered by position, with stock summary and axis values. */
export async function readVariants(
  db: Db,
  productId: string,
  onlyId?: string,
): Promise<VariantDto[]> {
  const rows = await db
    .select({
      v: productVariants,
      itemId: inventoryItems.id,
      onHand: inventoryItems.onHand,
      reserved: inventoryItems.reserved,
      available: sql<number | null>`${inventoryItems.available}`,
    })
    .from(productVariants)
    .leftJoin(inventoryItems, eq(inventoryItems.variantId, productVariants.id))
    .where(
      onlyId === undefined
        ? eq(productVariants.productId, productId)
        : and(eq(productVariants.productId, productId), eq(productVariants.id, onlyId)),
    )
    .orderBy(asc(productVariants.position), asc(productVariants.id));
  const axis = await readAxisValues(
    db,
    rows.map((r) => r.v.id),
  );
  return rows.map(({ v, itemId, onHand, reserved, available }): VariantDto => ({
    id: v.id,
    productId: v.productId,
    sku: v.sku,
    priceMinor: v.priceMinor,
    compareAtMinor: v.compareAtMinor,
    weightG: v.weightG,
    position: v.position,
    status: v.status as VariantStatus,
    axisValues: axis.get(v.id) ?? {},
    inventory:
      itemId === null || onHand === null || reserved === null || available === null
        ? null
        : { itemId, onHand, reserved, available },
    version: v.version,
    createdAt: iso(v.createdAt),
    updatedAt: iso(v.updatedAt),
  }));
}

export async function getVariant(
  db: Db,
  productId: string,
  variantId: string,
): Promise<VariantDto | null> {
  return (await readVariants(db, productId, variantId))[0] ?? null;
}

// ---- helpers ---------------------------------------------------------------------------------

/** Locks the product row; the product lock serialises every variant-set change of that product. */
async function lockProduct(tx: Db, productId: string) {
  const [row] = await tx.select().from(products).where(eq(products.id, productId)).for('update');
  if (!row) throw notFound();
  return row;
}

function mapVariantConstraint(error: unknown): AppError | undefined {
  if (isUniqueViolation(error, 'product_variants_sku_uq')) return skuTaken();
  if (isUniqueViolation(error, 'product_variants_gift_box_single_uq')) {
    return new AppError('conflict', 'A gift box has exactly one variant.', [
      {
        pointer: '/params/id',
        code: 'gift-box-single-variant',
        message: 'Hədiyyə qutusunun yalnız bir variantı ola bilər.',
      },
    ]);
  }
  const v = pgViolation(error);
  if (v?.code === '23514' && v.constraint === 'product_variants_keep_last_ck') {
    return lastActive('/params/variantId');
  }
  if (v?.code === '23514' && v.constraint === 'product_variants_compare_at_ck') {
    return compareAtTooLow();
  }
  return undefined;
}

/** Bumps the product version (a variant-set change is a product change) and `updated_at`. */
const touchProduct = (tx: Db, productId: string) =>
  tx
    .update(products)
    .set({ updatedAt: sql`now()` })
    .where(eq(products.id, productId));

// ---- create ----------------------------------------------------------------------------------

/** `If-Match` carries the **product** version. Returns the new variant id. */
export async function createVariant(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  productId: string,
  expectedProductVersion: number,
  body: VariantCreateBody,
): Promise<string> {
  if (body.compareAtMinor != null && body.compareAtMinor <= body.priceMinor) {
    throw compareAtTooLow();
  }
  try {
    return await db.transaction(async (tx) => {
      const product = await lockProduct(tx, productId);
      if (product.version !== expectedProductVersion) throw staleProduct();
      let position = body.position;
      if (position === undefined) {
        const [max] = await tx
          .select({ max: sql<number | null>`max(${productVariants.position})` })
          .from(productVariants)
          .where(eq(productVariants.productId, productId));
        position = (max?.max ?? -1) + 1;
      }
      const [row] = await tx
        .insert(productVariants)
        .values({
          productId,
          productKind: product.kind,
          sku: body.sku,
          priceMinor: body.priceMinor,
          compareAtMinor: body.compareAtMinor ?? null,
          weightG: body.weightG ?? null,
          position,
          status: body.status ?? 'active',
        })
        .returning();
      if (!row) throw new Error('variant insert returned no row');
      if (body.axisValues) await replaceVariantAxis(tx, productId, row.id, body.axisValues);
      if (product.kind === 'standard') await createInventoryItem(tx, row.id);
      await touchProduct(tx, productId);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'variant.create',
        entityType: 'variant',
        entityId: row.id,
        after: snapshotOf(row, body.axisValues ?? {}),
        metadata: { productId },
        request: req,
      });
      return row.id;
    });
  } catch (error) {
    throw mapVariantConstraint(error) ?? error;
  }
}

// ---- update ----------------------------------------------------------------------------------

/** `If-Match` carries the **variant** version. */
export async function updateVariant(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  productId: string,
  variantId: string,
  expectedVersion: number,
  patch: VariantPatchBody,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const product = await lockProduct(tx, productId);
      const [row] = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.id, variantId), eq(productVariants.productId, productId)))
        .for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const axisBefore = (await readAxisValues(tx, [variantId])).get(variantId) ?? {};

      const priceMinor = patch.priceMinor ?? row.priceMinor;
      const compareAtMinor =
        patch.compareAtMinor === undefined ? row.compareAtMinor : patch.compareAtMinor;
      if (compareAtMinor !== null && compareAtMinor <= priceMinor) throw compareAtTooLow();

      const status = patch.status ?? row.status;
      if (row.status === 'active' && status === 'inactive' && product.status === 'published') {
        const [other] = await tx
          .select({ id: productVariants.id })
          .from(productVariants)
          .where(
            and(
              eq(productVariants.productId, productId),
              eq(productVariants.status, 'active'),
              ne(productVariants.id, variantId),
            ),
          )
          .limit(1);
        if (!other) throw lastActive('/body/status');
      }

      await tx
        .update(productVariants)
        .set({
          sku: patch.sku ?? row.sku,
          priceMinor,
          compareAtMinor,
          weightG: patch.weightG === undefined ? row.weightG : patch.weightG,
          position: patch.position ?? row.position,
          status,
          updatedAt: sql`now()`,
        })
        .where(eq(productVariants.id, variantId));
      if (patch.axisValues) await replaceVariantAxis(tx, productId, variantId, patch.axisValues);
      // A variant change is a product change (price range, publish eligibility): bump its ETag.
      await touchProduct(tx, productId);

      const [after] = await tx
        .select()
        .from(productVariants)
        .where(eq(productVariants.id, variantId));
      const axisAfter = (await readAxisValues(tx, [variantId])).get(variantId) ?? {};
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'variant.update',
        entityType: 'variant',
        entityId: variantId,
        before: snapshotOf(row, axisBefore),
        after: snapshotOf(after ?? row, axisAfter),
        metadata: { productId },
        request: req,
      });
    });
  } catch (error) {
    throw mapVariantConstraint(error) ?? error;
  }
}

// ---- delete ----------------------------------------------------------------------------------

/**
 * Deletes a variant that never held stock. An untouched stock row (zero, no movements) is removed
 * with it; stocked variants or ones with ledger history answer 409 `in-use` (deactivate instead).
 */
export async function deleteVariant(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  productId: string,
  variantId: string,
  expectedVersion: number,
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await lockProduct(tx, productId);
      const [row] = await tx
        .select()
        .from(productVariants)
        .where(and(eq(productVariants.id, variantId), eq(productVariants.productId, productId)))
        .for('update');
      if (!row) throw notFound();
      if (row.version !== expectedVersion) throw stale();
      const axis = (await readAxisValues(tx, [variantId])).get(variantId) ?? {};
      await tx
        .delete(inventoryItems)
        .where(
          and(
            eq(inventoryItems.variantId, variantId),
            eq(inventoryItems.onHand, 0),
            eq(inventoryItems.reserved, 0),
          ),
        );
      await tx.delete(productVariants).where(eq(productVariants.id, variantId));
      await touchProduct(tx, productId);
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'catalog.write',
        action: 'variant.delete',
        entityType: 'variant',
        entityId: variantId,
        before: snapshotOf(row, axis),
        metadata: { productId },
        request: req,
      });
    });
  } catch (error) {
    const mapped = mapVariantConstraint(error);
    if (mapped) throw mapped;
    if (isForeignKeyViolation(error)) {
      throw inUse(
        'The variant is referenced by stock or orders and cannot be deleted; deactivate it instead.',
      );
    }
    throw error;
  }
}

/** Ids of the variants of a product (used by product delete to clear untouched stock rows). */
export async function variantIdsOf(tx: Db, productId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(eq(productVariants.productId, productId));
  return rows.map((r) => r.id);
}

/** Removes untouched (zero, never moved) stock rows of the given variants before a product delete. */
export async function clearEmptyStock(tx: Db, variantIds: readonly string[]): Promise<void> {
  if (variantIds.length === 0) return;
  await tx
    .delete(inventoryItems)
    .where(
      and(
        inArray(inventoryItems.variantId, [...variantIds]),
        eq(inventoryItems.onHand, 0),
        eq(inventoryItems.reserved, 0),
      ),
    );
}
