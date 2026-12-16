import 'server-only';
import {
  orderNumberParams,
  type DeliveryProgressStatus,
  type OrderStatus,
  type OrderStatusView,
  type PaymentStatus,
} from '@/contracts/orders';
import { createMemoryLimiter, type MemoryLimiter } from '@/lib/box-builder/rate-limit';
import { azn } from '../catalog-public';
import { defineRoute, json, type RouteDeps } from '../http';
import { authorizedOrder } from './access';

export interface OrderRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the 60/min per order limiter. */
  readonly limiter?: MemoryLimiter;
}

export const STATUS_LIMIT = 60;

/**
 * `GET /api/v1/orders/{orderNumber}/status` (auth group `order-access`). Declared `public` for
 * `defineRoute`; access is decided per order here. The bucket is counted only after access is
 * proven, so nobody can exhaust another buyer's polling by guessing numbers.
 */
export function createOrderRoutes(options: OrderRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const limiter = options.limiter ?? createMemoryLimiter(STATUS_LIMIT, 60_000);

  const status = defineRoute({
    route: '/api/v1/orders/{orderNumber}/status',
    auth: 'public',
    input: { params: orderNumberParams },
    ...deps,
    handler: async ({ ctx, request, params }) => {
      const order = await authorizedOrder(
        ctx.db,
        params.orderNumber,
        request.headers.get('cookie'),
        ctx.now(),
      );
      limiter.hit(`order-status:${order.id}`, ctx.now());
      const view: OrderStatusView = {
        orderNumber: order.number,
        status: order.status as OrderStatus,
        paymentStatus: order.paymentStatus as PaymentStatus,
        deliveryStatus: order.deliveryStatus as DeliveryProgressStatus,
        total: azn(order.totalMinor),
      };
      return json(view);
    },
  });

  return { status };
}
