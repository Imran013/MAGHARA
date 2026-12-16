import 'server-only';
import { shipmentTransitionBody } from '@/contracts/orders';
import { idParams } from '@/contracts/staff-admin';
import { defineRoute, json, type RouteDeps } from '../http';
import { transitionShipment } from '../orders';
import { requestMeta, staffOf } from './common';

export interface AdminOrderRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

/** HTTP adapter for the delivery step of an order (S5.6). Other admin order routes are M7. */
export function createAdminOrderRoutes(options: AdminOrderRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};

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

  return { shipmentTransition };
}
