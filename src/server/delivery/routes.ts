import 'server-only';
import { deliveryQuoteBody, deliveryQuoteQuery, type DeliveryQuote } from '@/contracts/delivery';
import { createMemoryLimiter, type MemoryLimiter } from '@/lib/box-builder/rate-limit';
import { priceQuoteMethods } from '../checkout';
import { getCart, resolveCartActor } from '../cart';
import { defineRoute, json, type RouteDeps, type RouteGuard } from '../http';
import { quoteMethods } from './quote';

export interface DeliveryRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the 30/min per IP limiter. */
  readonly limiter?: MemoryLimiter;
}

export const QUOTE_LIMIT = 30;

/** `POST /api/v1/delivery/quote`: nothing is written; the subtotal comes from the actor's cart. */
export function createDeliveryRoutes(options: DeliveryRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const limiter = options.limiter ?? createMemoryLimiter(QUOTE_LIMIT, 60_000);
  const rateGuard: RouteGuard = ({ ctx, clientIp }) => {
    limiter.hit(`delivery-quote:${clientIp ?? 'unknown'}`, ctx.now());
  };

  const quote = defineRoute({
    route: '/api/v1/delivery/quote',
    auth: 'public',
    guards: [rateGuard],
    input: { query: deliveryQuoteQuery, body: deliveryQuoteBody },
    ...deps,
    handler: async ({ ctx, request, query, body }) => {
      const actor = await resolveCartActor(ctx.db, request.headers.get('cookie'), ctx.now());
      const view = await getCart(ctx.db, actor, ctx.now(), query.locale);
      const { subtotal } = view;
      const methods = await quoteMethods(ctx.db, body.address, subtotal.amountMinor, query.locale);
      const result: DeliveryQuote = {
        subtotal,
        methods: await priceQuoteMethods(ctx.db, { actor, view, methods, now: ctx.now() }),
      };
      return json(result);
    },
  });

  return { quote };
}
