import 'server-only';
import { cartLineCreateBody, cartLineParams, cartLinePatchBody, cartQuery } from '@/contracts/cart';
import { cartCouponBody } from './coupon-contract';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { cartCookie } from './cookie';
import {
  addCartLine,
  applyCartCoupon,
  removeCartCoupon,
  getCart,
  removeCartLine,
  resolveCartActor,
  updateCartLine,
  type CartWrite,
} from './service';

export interface CartRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

const written = ({ cart, token }: CartWrite, status = 200) =>
  json(cart, {
    status,
    ...(token !== undefined ? { headers: { 'set-cookie': cartCookie(token) } } : {}),
  });

const actorOf = (ctx: Ctx, request: Request) =>
  resolveCartActor(ctx.db, request.headers.get('cookie'), ctx.now());

/**
 * `/api/v1/cart` (auth group `cart`: guest cookie or customer session). Declared `public` for
 * `defineRoute`; ownership is resolved here and enforced in every query. CSRF applies.
 */
export function createCartRoutes(options: CartRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};

  const cartGet = defineRoute({
    route: '/api/v1/cart',
    auth: 'public',
    input: { query: cartQuery },
    ...deps,
    handler: async ({ ctx, request, query }) =>
      json(await getCart(ctx.db, await actorOf(ctx, request), ctx.now(), query.locale)),
  });

  const lineCreate = defineRoute({
    route: '/api/v1/cart/lines',
    auth: 'public',
    input: { query: cartQuery, body: cartLineCreateBody },
    ...deps,
    handler: async ({ ctx, request, query, body, clientIp }) => {
      const actor = await actorOf(ctx, request);
      return written(
        await addCartLine(ctx.db, actor, ctx.now(), query.locale, body, clientIp),
        201,
      );
    },
  });

  const linePatch = defineRoute({
    route: '/api/v1/cart/lines/{lineId}',
    auth: 'public',
    input: { query: cartQuery, params: cartLineParams, body: cartLinePatchBody },
    ...deps,
    handler: async ({ ctx, request, query, params, body }) => {
      const actor = await actorOf(ctx, request);
      return written(
        await updateCartLine(ctx.db, actor, ctx.now(), query.locale, params.lineId, body),
      );
    },
  });

  const lineDelete = defineRoute({
    route: '/api/v1/cart/lines/{lineId}',
    auth: 'public',
    input: { query: cartQuery, params: cartLineParams },
    ...deps,
    handler: async ({ ctx, request, query, params }) => {
      const actor = await actorOf(ctx, request);
      return written(await removeCartLine(ctx.db, actor, ctx.now(), query.locale, params.lineId));
    },
  });

  const couponPut = defineRoute({
    route: '/api/v1/cart/coupon',
    auth: 'public',
    input: { query: cartQuery, body: cartCouponBody },
    ...deps,
    handler: async ({ ctx, request, query, body, clientIp }) =>
      written(
        await applyCartCoupon(
          ctx.db,
          await actorOf(ctx, request),
          ctx.now(),
          query.locale,
          body.code,
          clientIp,
        ),
      ),
  });

  const couponDelete = defineRoute({
    route: '/api/v1/cart/coupon',
    auth: 'public',
    input: { query: cartQuery },
    ...deps,
    handler: async ({ ctx, request, query }) =>
      written(await removeCartCoupon(ctx.db, await actorOf(ctx, request), ctx.now(), query.locale)),
  });

  return { couponPut, couponDelete, cartGet, lineCreate, linePatch, lineDelete };
}
