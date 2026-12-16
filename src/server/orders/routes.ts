import 'server-only';
import {
  orderListQuery,
  orderLookupBody,
  orderNumberParams,
  type DeliveryProgressStatus,
  type OrderStatus,
  type OrderStatusView,
  type PaymentStatus,
} from '@/contracts/orders';
import { createMemoryLimiter, type MemoryLimiter } from '@/lib/box-builder/rate-limit';
import { azn } from '../catalog-public';
import { decodeSecretKey, getConfig } from '../config';
import type { Ctx, Db } from '../context';
import { defineRoute, json, type RouteDeps, type RouteGuard } from '../http';
import { failClosed, hit, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import { authorizedOrder, issueLookupAccess, orderAccess } from './access';
import { findCustomerOrder, findOrderByContact, listCustomerOrders, orderDetail } from './views';

export interface OrderRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the 60/min per order limiter. */
  readonly limiter?: MemoryLimiter;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

export const STATUS_LIMIT = 60;
/** api-contracts.md section 3: guest order lookup, per hour. */
export const LOOKUP_IP_LIMIT = 10;
export const LOOKUP_NUMBER_LIMIT = 5;
const HOUR_MS = 60 * 60 * 1000;

/** PostgreSQL bucket; a database fault answers 503, never "allowed". */
async function limitLookup(db: Db, key: string, max: number, now: Date): Promise<void> {
  if ((await failClosed(() => hit(db, key, HOUR_MS, now))) > max) {
    throw new AppError('rate-limited', 'Too many attempts. Try again later.', undefined, {
      retryAfterSeconds: windowRetryAfter(now, HOUR_MS),
    });
  }
}

const lookupIpGuard: RouteGuard = ({ ctx, clientIp }) =>
  limitLookup(ctx.db, `order-lookup:ip:${clientIp ?? 'unknown'}`, LOOKUP_IP_LIMIT, ctx.now());

function customerIdFrom(ctx: Ctx): string {
  if (!ctx.customer) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.customer.customerId;
}

/**
 * Buyer-facing order routes. The `order-access` routes are declared `public` for `defineRoute`;
 * access is decided per order here. The status bucket is counted only after access is proven, so
 * nobody can exhaust another buyer's polling by guessing numbers.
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
      const body: OrderStatusView = {
        orderNumber: order.number,
        status: order.status as OrderStatus,
        paymentStatus: order.paymentStatus as PaymentStatus,
        deliveryStatus: order.deliveryStatus as DeliveryProgressStatus,
        total: azn(order.totalMinor),
      };
      return json(body);
    },
  });

  const view = defineRoute({
    route: '/api/v1/orders/{orderNumber}',
    auth: 'public',
    input: { params: orderNumberParams },
    ...deps,
    handler: async ({ ctx, request, params }) => {
      const { order, full } = await orderAccess(
        ctx.db,
        params.orderNumber,
        request.headers.get('cookie'),
        ctx.now(),
      );
      limiter.hit(`order-view:${order.id}`, ctx.now());
      return json(await orderDetail(ctx.db, order, !full));
    },
  });

  const lookup = defineRoute({
    route: '/api/v1/orders/lookup',
    auth: 'public',
    guards: [lookupIpGuard],
    input: { body: orderLookupBody },
    ...deps,
    handler: async ({ ctx, body }) => {
      const now = ctx.now();
      // Counted for every number, existing or not, so the 429 reveals nothing.
      const key = `order-lookup:number:${body.orderNumber}`;
      await limitLookup(ctx.db, key, LOOKUP_NUMBER_LIMIT, now);
      const order = await findOrderByContact(ctx.db, body);
      const cookie = await issueLookupAccess(ctx.db, order.id, now);
      return json(await orderDetail(ctx.db, order, true), { headers: { 'set-cookie': cookie } });
    },
  });

  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const accountList = defineRoute({
    route: '/api/v1/account/orders',
    auth: 'customer',
    input: { query: orderListQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json(await listCustomerOrders(ctx.db, cursorKey(), customerIdFrom(ctx), query)),
  });

  const accountDetail = defineRoute({
    route: '/api/v1/account/orders/{orderNumber}',
    auth: 'customer',
    input: { params: orderNumberParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const order = await findCustomerOrder(ctx.db, customerIdFrom(ctx), params.orderNumber);
      return json(await orderDetail(ctx.db, order, false));
    },
  });

  return { status, view, lookup, accountList, accountDetail };
}
