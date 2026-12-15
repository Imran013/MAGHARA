// Typed calls for the inventory admin API (`/api/v1/admin/inventory`). Adjustments carry an
// `Idempotency-Key` (deltas commute, so there is no `If-Match`); the dialog keeps one key per
// session and mints a new one only when the user changes the values.
import type {
  AdjustBody,
  InventoryAdjustmentDto,
  InventoryItemDto,
  InventoryMovementDto,
} from '@/contracts/inventory-admin';
import type { Page } from '@/contracts/staff-admin';
import { adminFetch, type AdminResult } from '../admin-api';

export const INVENTORY_PATH = '/api/v1/admin/inventory';

export type InventoryPage = Page<InventoryItemDto>;
export type MovementsPage = Page<InventoryMovementDto>;

export function inventoryListPath(params: {
  q?: string;
  lowStock?: boolean;
  cursor?: string;
}): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.lowStock) search.set('lowStock', 'true');
  if (params.cursor) search.set('cursor', params.cursor);
  const text = search.toString();
  return text === '' ? INVENTORY_PATH : `${INVENTORY_PATH}?${text}`;
}

export function movementsPath(itemId: string, cursor?: string): string {
  const base = `${INVENTORY_PATH}/${itemId}/movements`;
  return cursor ? `${base}?${new URLSearchParams({ cursor }).toString()}` : base;
}

export function adjustStock(
  itemId: string,
  body: AdjustBody,
  idempotencyKey: string,
): Promise<AdminResult<InventoryAdjustmentDto>> {
  return adminFetch<InventoryAdjustmentDto>('POST', `${INVENTORY_PATH}/${itemId}/adjustments`, {
    body,
    idempotencyKey,
  });
}
