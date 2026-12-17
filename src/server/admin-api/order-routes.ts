import 'server-only';
import {
  adminOrderCancelBody,
  adminOrderListQuery,
  adminOrderTransitionBody,
  shipmentTransitionBody,
} from '@/contracts/orders';
import { idParams } from '@/contracts/staff-admin';
import { decodeSecretKey, getConfig } from '../config';
import {
  cancelAdminOrder,
  getAdminOrder,
  listAdminOrders,
  transitionAdminOrder,
} from '../admin-orders';
import { defineRoute, json, type RouteDeps } from '../http';
import { transitionShipment } from '../orders';
import { requestMeta, staffOf } from './common';

export interface AdminOrderRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

/** HTTP adapter for staff order administration (S7.4) and the delivery step (S5.6). */
export function createAdminOrderRoutes(options: AdminOrderRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};

  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const list = defineRoute({
    route: '/api/v1/admin/orders',
    auth: 'staff',
    permission: 'orders.read',
    input: { query: adminOrderListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listAdminOrders(ctx.db, cursorKey(), query)),
  });

  const get = defineRoute({
    route: '/api/v1/admin/orders/{id}',
    auth: 'staff',
    permission: 'orders.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getAdminOrder(ctx.db, params.id)),
  });

  const transition = defineRoute({
    route: '/api/v1/admin/orders/{id}/transitions',
    auth: 'staff',
    permission: 'orders.update',
    input: { params: idParams, body: adminOrderTransitionBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await transitionAdminOrder(ctx.db, {
          orderId: params.id,
          body,
          staffId: staffOf(ctx).userId,
          now: ctx.now(),
          request: requestMeta(ctx, request, clientIp),
        }),
      ),
  });

  const cancel = defineRoute({
    route: '/api/v1/admin/orders/{id}/cancel',
    auth: 'staff',
    permission: 'orders.cancel',
    input: { params: idParams, body: adminOrderCancelBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await cancelAdminOrder(ctx.db, {
          orderId: params.id,
          body,
          staffId: staffOf(ctx).userId,
          now: ctx.now(),
          request: requestMeta(ctx, request, clientIp),
        }),
      ),
  });

  const shipmentTransition = defineRoute({
    route: '/api/v1/admin/orders/{id}/shipment/transitions',
    auth: 'staff',
    permission: 'delivery.write',
    input: { params: idParams, body: shipmentTransitionBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await transitionShipment(ctx.db, {
          orderId: params.id,
          body,
          staffId: staffOf(ctx).userId,
          now: ctx.now(),
          request: requestMeta(ctx, request, clientIp),
        }),
      ),
  });

  return { list, get, transition, cancel, shipmentTransition };
}
