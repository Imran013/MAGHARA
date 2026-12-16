import 'server-only';
import { checkoutOrderBody, type PlacedOrder } from '@/contracts/checkout';
import { resolveCartActor } from '../cart';
import { azn } from '../catalog-public';
import { getConfig } from '../config';
import { defineRoute, idempotencyKey, json, type RouteDeps, type RouteGuard } from '../http';
import { issueCheckoutAccess } from '../orders';
import { failClosed, hit, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import { placeOrder } from './place-order';

export interface CheckoutRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: marks orders as test orders. Production: the sandbox payment provider is active. */
  readonly isTest?: () => boolean;
}

/** api-contracts.md section 3: place order, per IP and per customer. */
export const PLACE_ORDER_LIMIT = 10;
const HOUR_MS = 60 * 60 * 1000;

/** Counted before anything else; a database fault answers 503, never "allowed". */
const rateGuard: RouteGuard = async ({ ctx, request, clientIp }) => {
  const now = ctx.now();
  const limit = async (key: string) => {
    if ((await failClosed(() => hit(ctx.db, key, HOUR_MS, now))) > PLACE_ORDER_LIMIT) {
      throw new AppError('rate-limited', 'Too many orders. Try again later.', undefined, {
        retryAfterSeconds: windowRetryAfter(now, HOUR_MS),
      });
    }
  };
  await limit(`place-order:ip:${clientIp ?? 'unknown'}`);
  const actor = await resolveCartActor(ctx.db, request.headers.get('cookie'), now);
  if (actor.kind === 'customer') await limit(`place-order:customer:${actor.customerId}`);
};

/**
 * `POST /api/v1/checkout/orders` (auth group `cart`, declared `public`; ownership is the actor's
 * own cart). Guests also get the order-access cookie; a replay issues a fresh one, so a lost
 * response never leaves the buyer locked out of the order.
 */
export function createCheckoutRoutes(options: CheckoutRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const isTest = options.isTest ?? (() => getConfig().PAYMENT_PROVIDER === 'sandbox');

  const orderCreate = defineRoute({
    route: '/api/v1/checkout/orders',
    auth: 'public',
    guards: [rateGuard],
    input: { body: checkoutOrderBody },
    ...deps,
    handler: async ({ ctx, request, body }) => {
      const key = idempotencyKey(request);
      const now = ctx.now();
      const actor = await resolveCartActor(ctx.db, request.headers.get('cookie'), now);
      const order = await placeOrder(ctx.db, {
        actor,
        body,
        now,
        isTest: isTest(),
        idempotencyKey: key,
      });
      const placed: PlacedOrder = {
        orderNumber: order.orderNumber,
        total: azn(order.totalMinor),
        paymentRedirectUrl: null,
      };
      return json(placed, {
        status: 201,
        ...(actor.kind === 'guest'
          ? { headers: { 'set-cookie': await issueCheckoutAccess(ctx.db, order.orderId, now) } }
          : {}),
      });
    },
  });

  return { orderCreate };
}
