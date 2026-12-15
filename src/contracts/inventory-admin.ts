// Inventory admin contracts (plan docs/architecture/m2-catalog-admin-plan.md section 3.5).
// Framework-free: safe to import from client code.
import { z } from 'zod';
import { zLine } from './catalog-admin-common';
import { MAX_ADMIN_PAGE, searchTerm } from './staff-admin';

export const MAX_ADJUSTMENT = 100_000;

export const itemParams = z.strictObject({ itemId: z.uuid() });

const limit = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(MAX_ADMIN_PAGE))
  .optional();
const cursor = z.string().min(1).max(512).optional();

export const inventoryListQuery = z.strictObject({
  limit,
  cursor,
  q: searchTerm.optional(),
  lowStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const movementsQuery = z.strictObject({ limit, cursor });

export const adjustBody = z.strictObject({
  delta: z
    .int()
    .min(-MAX_ADJUSTMENT)
    .max(MAX_ADJUSTMENT)
    .refine((v) => v !== 0, { message: 'zero_delta' }),
  reason: zLine(300, 3),
});

export type InventoryListQuery = z.output<typeof inventoryListQuery>;
export type MovementsQuery = z.output<typeof movementsQuery>;
export type AdjustBody = z.output<typeof adjustBody>;

export interface InventoryItemDto {
  id: string;
  /** Null for a packaging item (`variantId` and `productId` are both null then). */
  variantId: string | null;
  sku: string;
  productId: string | null;
  /** Product or packaging name: az, else en, else null. */
  productName: string | null;
  onHand: number;
  reserved: number;
  available: number;
  /** The item's own threshold; null = the global default applies. */
  lowStockThreshold: number | null;
  /** The threshold actually applied. */
  effectiveLowStockThreshold: number;
  lowStock: boolean;
  version: number;
  updatedAt: string;
}

export interface InventoryMovementDto {
  id: string;
  inventoryItemId: string;
  type: string;
  deltaOnHand: number;
  deltaReserved: number;
  onHandAfter: number;
  reservedAfter: number;
  reason: string | null;
  staffUserId: string | null;
  at: string;
}

export interface InventoryAdjustmentDto {
  item: InventoryItemDto;
  movement: InventoryMovementDto;
}
