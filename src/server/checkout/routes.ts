import 'server-only';
import { checkoutOrderBody, type PlacedOrder } from '@/contracts/checkout';
import { resolveCartActor } from '../cart';
import { azn } from '../catalog-public';
import { defineRoute, idempotencyKey, json, type RouteDeps, type RouteGuard } from '../http';
import { issueCheckoutAccess } from '../orders';
import { getPaymentRuntime, startPayment, type PaymentRuntime } from '../payments';
import { failClosed, hit, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import { placeOrder } from './place-order';

export interface CheckoutRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the configured payment provider. */
  readonly payments?: PaymentRuntime;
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
      const payments = options.payments ?? getPaymentRuntime();
      const order = await placeOrder(ctx.db, {
        actor,
        body,
        now,
        payments,
        idempotencyKey: key,
      });
      const placed: PlacedOrder = {
        orderNumber: order.orderNumber,
        total: azn(order.totalMinor),
        // Outside the order transaction: a silent provider leaves the order payable by retry.
        paymentRedirectUrl: await startPayment(ctx.db, payments, order.orderId, now, ctx.logger),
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
