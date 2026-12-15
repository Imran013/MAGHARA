import 'server-only';
import {
  adjustBody,
  inventoryListQuery,
  itemParams,
  movementsQuery,
} from '@/contracts/inventory-admin';
import { decodeSecretKey, getConfig } from '../config';
import { defineRoute, json, type RouteDeps } from '../http';
import { adjustInventory, listInventory, listMovements } from '../inventory';
import { idempotencyKey, requestMeta, staffOf } from './common';

export interface AdminInventoryRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

/** HTTP adapters for stock (plan docs/architecture/m2-catalog-admin-plan.md section 3.5). */
export function createAdminInventoryRoutes(options: AdminInventoryRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const inventoryList = defineRoute({
    route: '/api/v1/admin/inventory',
    auth: 'staff',
    permission: 'inventory.read',
    input: { query: inventoryListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listInventory(ctx.db, cursorKey(), query)),
  });

  const inventoryAdjust = defineRoute({
    route: '/api/v1/admin/inventory/{itemId}/adjustments',
    auth: 'staff',
    permission: 'inventory.adjust',
    input: { params: itemParams, body: adjustBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const { result, replay } = await adjustInventory(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.itemId,
        { body, idempotencyKey: idempotencyKey(request) },
      );
      return json(result, {
        status: 201,
        headers: replay ? { 'idempotent-replay': 'true' } : {},
      });
    },
  });

  const inventoryMovements = defineRoute({
    route: '/api/v1/admin/inventory/{itemId}/movements',
    auth: 'staff',
    permission: 'inventory.read',
    input: { params: itemParams, query: movementsQuery },
    ...deps,
    handler: async ({ ctx, params, query }) =>
      json(await listMovements(ctx.db, cursorKey(), params.itemId, query)),
  });

  return { inventoryList, inventoryAdjust, inventoryMovements };
}
