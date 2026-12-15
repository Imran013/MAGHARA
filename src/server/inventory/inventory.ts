import 'server-only';
import { and, asc, eq, ilike, or, sql } from 'drizzle-orm';
import {
  inventoryItems,
  inventoryMovements,
  packagingOptions,
  packagingOptionTranslations,
  productTranslations,
  productVariants,
  storeSettings,
} from '@/db/schema';
import type {
  AdjustBody,
  InventoryAdjustmentDto,
  InventoryItemDto,
  InventoryListQuery,
  InventoryMovementDto,
  MovementsQuery,
} from '@/contracts/inventory-admin';
import { DEFAULT_ADMIN_PAGE, type Page } from '@/contracts/staff-admin';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { runIdempotent } from '../idempotency';
import { AppError, escapeLike, sanitizeText, signCursor, verifyCursor } from '../shared';
import type { AuthRequest } from '../staff';

const notFound = () => new AppError('not-found', 'Not found.');
const INT_MAX = 2_147_483_647;
const FALLBACK_LOW_STOCK = 5;

const badCursor = () =>
  new AppError('validation', 'Request validation failed.', [
    { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
  ]);

/** Creates the stock row of a new standard variant (`on_hand = 0`, no movement: ledger sums stay 0). */
export async function createInventoryItem(tx: Db, variantId: string): Promise<string> {
  const [row] = await tx
    .insert(inventoryItems)
    .values({ variantId, onHand: 0 })
    .returning({ id: inventoryItems.id });
  if (!row) throw new Error('inventory item insert returned no row');
  return row.id;
}

// ---- Reads -----------------------------------------------------------------------------------

/** Global default threshold (`inventory.low_stock_default`); a malformed value falls back to 5. */
async function defaultThreshold(db: Db): Promise<number> {
  const [row] = await db
    .select({ value: storeSettings.value })
    .from(storeSettings)
    .where(eq(storeSettings.key, 'inventory.low_stock_default'));
  const v = row?.value;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= INT_MAX
    ? v
    : FALLBACK_LOW_STOCK;
}

const productName = (locale: string) =>
  sql<
    string | null
  >`(SELECT pt.name FROM product_translations pt WHERE pt.product_id = ${productVariants.productId} AND pt.locale = ${locale})`;

const packagingName = (locale: string) =>
  sql<
    string | null
  >`(SELECT pt.name FROM packaging_option_translations pt WHERE pt.packaging_option_id = ${inventoryItems.packagingOptionId} AND pt.locale = ${locale})`;

const itemColumns = {
  id: inventoryItems.id,
  variantId: productVariants.id,
  sku: sql<string>`coalesce(${productVariants.sku}, ${packagingOptions.sku})::text`,
  productId: productVariants.productId,
  nameAz: sql<string | null>`coalesce(${productName('az')}, ${packagingName('az')})`,
  nameEn: sql<string | null>`coalesce(${productName('en')}, ${packagingName('en')})`,
  onHand: inventoryItems.onHand,
  reserved: inventoryItems.reserved,
  available: sql<number>`${inventoryItems.available}`,
  lowStockThreshold: inventoryItems.lowStockThreshold,
  version: inventoryItems.version,
  updatedAt: inventoryItems.updatedAt,
};

const itemBase = (db: Db) =>
  db
    .select(itemColumns)
    .from(inventoryItems)
    .leftJoin(productVariants, eq(productVariants.id, inventoryItems.variantId))
    .leftJoin(packagingOptions, eq(packagingOptions.id, inventoryItems.packagingOptionId));

type ItemRow = Awaited<ReturnType<ReturnType<typeof itemBase>['limit']>>[number];

function toItemDto(r: ItemRow, fallback: number): InventoryItemDto {
  const effective = r.lowStockThreshold ?? fallback;
  return {
    id: r.id,
    variantId: r.variantId,
    sku: r.sku,
    productId: r.productId,
    productName: r.nameAz ?? r.nameEn,
    onHand: r.onHand,
    reserved: r.reserved,
    available: r.available,
    lowStockThreshold: r.lowStockThreshold,
    effectiveLowStockThreshold: effective,
    lowStock: r.available <= effective,
    version: r.version,
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function getItem(db: Db, id: string): Promise<InventoryItemDto | null> {
  const [row] = await itemBase(db).where(eq(inventoryItems.id, id));
  return row ? toItemDto(row, await defaultThreshold(db)) : null;
}

/** Stock list ordered by availability (lowest first), keyset `(available, id)`. */
export async function listInventory(
  db: Db,
  cursorKey: Uint8Array,
  query: InventoryListQuery,
): Promise<Page<InventoryItemDto>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const fallback = await defaultThreshold(db);
  const scope = `inventory-list:${query.lowStock === true ? '1' : '0'}:${JSON.stringify(query.q ?? null)}`;
  const conds: ReturnType<typeof sql>[] = [];
  if (query.lowStock === true) {
    conds.push(
      sql`${inventoryItems.available} <= coalesce(${inventoryItems.lowStockThreshold}, ${fallback}::int)`,
    );
  }
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    const match = or(
      ilike(sql`coalesce(${productVariants.sku}, ${packagingOptions.sku})::text`, pattern),
      sql`EXISTS (SELECT 1 FROM ${productTranslations} pt WHERE pt.product_id = ${productVariants.productId} AND pt.name ILIKE ${pattern})`,
      sql`EXISTS (SELECT 1 FROM ${packagingOptionTranslations} pot WHERE pot.packaging_option_id = ${inventoryItems.packagingOptionId} AND pot.name ILIKE ${pattern})`,
    );
    if (match) conds.push(match);
  }
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [avail, id] = v ?? [];
    if (avail === undefined || id === undefined || v?.length !== 2 || !/^-?\d{1,10}$/.test(avail)) {
      throw badCursor();
    }
    conds.push(
      sql`(${inventoryItems.available}, ${inventoryItems.id}) > (${avail}::int, ${id}::uuid)`,
    );
  }
  const rows = await itemBase(db)
    .where(and(...conds))
    .orderBy(asc(inventoryItems.available), asc(inventoryItems.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => toItemDto(r, fallback)),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [String(last.available), last.id])
        : null,
  };
}

const movementColumns = {
  id: inventoryMovements.id,
  inventoryItemId: inventoryMovements.inventoryItemId,
  type: inventoryMovements.type,
  deltaOnHand: inventoryMovements.deltaOnHand,
  deltaReserved: inventoryMovements.deltaReserved,
  onHandAfter: inventoryMovements.onHandAfter,
  reservedAfter: inventoryMovements.reservedAfter,
  reason: inventoryMovements.reason,
  staffUserId: inventoryMovements.staffUserId,
  at: inventoryMovements.at,
  atText: sql<string>`${inventoryMovements.at}::text`,
};

const toMovementDto = (r: {
  id: string;
  inventoryItemId: string;
  type: string;
  deltaOnHand: number;
  deltaReserved: number;
  onHandAfter: number;
  reservedAfter: number;
  reason: string | null;
  staffUserId: string | null;
  at: Date;
}): InventoryMovementDto => ({
  id: r.id,
  inventoryItemId: r.inventoryItemId,
  type: r.type,
  deltaOnHand: r.deltaOnHand,
  deltaReserved: r.deltaReserved,
  onHandAfter: r.onHandAfter,
  reservedAfter: r.reservedAfter,
  reason: r.reason,
  staffUserId: r.staffUserId,
  at: r.at.toISOString(),
});

/** Ledger of one item, newest first, keyset `(at, id)` descending. */
export async function listMovements(
  db: Db,
  cursorKey: Uint8Array,
  itemId: string,
  query: MovementsQuery,
): Promise<Page<InventoryMovementDto>> {
  const [exists] = await db
    .select({ id: inventoryItems.id })
    .from(inventoryItems)
    .where(eq(inventoryItems.id, itemId));
  if (!exists) throw notFound();
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const scope = `inventory-movements:${itemId}`;
  const conds: ReturnType<typeof sql>[] = [eq(inventoryMovements.inventoryItemId, itemId)];
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) throw badCursor();
    conds.push(
      sql`(${inventoryMovements.at}, ${inventoryMovements.id}) < (${ts}::timestamptz, ${id}::uuid)`,
    );
  }
  const rows = await db
    .select(movementColumns)
    .from(inventoryMovements)
    .where(and(...conds))
    .orderBy(sql`${inventoryMovements.at} DESC`, sql`${inventoryMovements.id} DESC`)
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toMovementDto),
    nextCursor:
      rows.length > limit && last ? signCursor(cursorKey, scope, [last.atText, last.id]) : null,
  };
}

// ---- Adjustment ------------------------------------------------------------------------------

export interface AdjustOutcome {
  readonly result: InventoryAdjustmentDto;
  readonly replay: boolean;
}

const belowReserved = () =>
  new AppError('conflict', 'The adjustment would put stock on hand below the reserved quantity.', [
    {
      pointer: '/body/delta',
      code: 'below-reserved',
      message: 'Düzəliş ehtiyatda olan miqdarı rezerv edilmiş miqdardan aşağı salır.',
    },
  ]);

/**
 * `POST /admin/inventory/{itemId}/adjustments` (Idempotency-Key required, 24 h replay). One
 * transaction: lock the row, conditional UPDATE (`on_hand + delta >= reserved`), `adjustment`
 * movement and `inventory.adjust` audit. A rejected adjustment rolls back, including the
 * idempotency claim, so a retry after fixing the cause runs again.
 */
export async function adjustInventory(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  itemId: string,
  input: { body: AdjustBody; idempotencyKey: string },
): Promise<AdjustOutcome> {
  const { delta } = input.body;
  const reason = sanitizeText(input.body.reason).trim();
  const out = await runIdempotent<InventoryAdjustmentDto>(db, {
    scope: `staff:${actor.userId}`,
    key: input.idempotencyKey,
    endpoint: `POST /admin/inventory/${itemId}/adjustments`,
    body: { delta, reason },
    now: req.now,
    work: async (tx) => {
      const [before] = await tx
        .select({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved })
        .from(inventoryItems)
        .where(eq(inventoryItems.id, itemId))
        .for('update');
      if (!before) throw notFound();
      if (before.onHand + delta > INT_MAX) {
        throw new AppError('validation', 'Request validation failed.', [
          { pointer: '/body/delta', code: 'too_large', message: 'Miqdar çox böyükdür.' },
        ]);
      }
      const [after] = await tx
        .update(inventoryItems)
        .set({
          onHand: sql`${inventoryItems.onHand} + ${delta}`,
          version: sql`${inventoryItems.version} + 1`,
          updatedAt: req.now,
        })
        .where(
          and(
            eq(inventoryItems.id, itemId),
            sql`${inventoryItems.onHand} + ${delta} >= ${inventoryItems.reserved}`,
          ),
        )
        .returning({ onHand: inventoryItems.onHand, reserved: inventoryItems.reserved });
      if (!after) throw belowReserved();
      const [movement] = await tx
        .insert(inventoryMovements)
        .values({
          inventoryItemId: itemId,
          type: 'adjustment',
          deltaOnHand: delta,
          deltaReserved: 0,
          onHandAfter: after.onHand,
          reservedAfter: after.reserved,
          reason,
          staffUserId: actor.userId,
        })
        .returning(movementColumns);
      if (!movement) throw new Error('movement insert returned no row');
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'inventory.adjust',
        action: 'inventory.adjust',
        entityType: 'inventory_item',
        entityId: itemId,
        before: { onHand: before.onHand, reserved: before.reserved },
        after: { onHand: after.onHand, reserved: after.reserved },
        metadata: { delta, reason },
        request: req,
      });
      const item = await getItem(tx, itemId);
      if (!item) throw new Error('adjusted item vanished');
      return { status: 201, body: { item, movement: toMovementDto(movement) } };
    },
  });
  return { result: out.body, replay: out.replay };
}
