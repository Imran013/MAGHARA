import 'server-only';
import {
  MAX_QUERY_BYTES,
  MAX_QUERY_PARAMS,
  categoryListQuery,
  productDetailParams,
  productDetailQuery,
  productListQuery,
  SLUG_RULE,
} from '@/contracts/catalog-public';
import { decodeSecretKey, getConfig } from '../config';
import { defineRoute, json, type RouteDeps, type RouteGuard } from '../http';
import { AppError } from '../shared';
import { listPublicCategories } from './categories';
import { notFound } from './common';
import { listPublicProducts } from './listing';
import { getPublicProduct } from './product';

export interface PublicCatalogRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

const tooLarge = (code: string, message: string) =>
  new AppError('validation', 'Request validation failed.', [{ pointer: '/query', code, message }]);

/** Request-shape limits (ADR-022 section 2.4): at most 64 parameters and a 2 KB query string. */
export const queryShapeGuard: RouteGuard = ({ request }) => {
  const { search } = new URL(request.url);
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (new TextEncoder().encode(raw).length > MAX_QUERY_BYTES) {
    throw tooLarge('too_big', 'Sorğu sətri çox uzundur.');
  }
  if (raw !== '' && raw.split('&').filter((p) => p !== '').length > MAX_QUERY_PARAMS) {
    throw tooLarge('too_many_params', 'Sorğu parametrlərinin sayı çox böyükdür.');
  }
};

/** Unauthenticated read-only catalog routes (ADR-022 section 2.4, S2.6/S2.7). */
export function createPublicCatalogRoutes(options: PublicCatalogRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const productsList = defineRoute({
    route: '/api/v1/products',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: productListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPublicProducts(ctx.db, cursorKey(), query)),
  });

  const categoriesList = defineRoute({
    route: '/api/v1/categories',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: categoryListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPublicCategories(ctx.db, query)),
  });

  const productGet = defineRoute({
    route: '/api/v1/products/{slug}',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: productDetailQuery, params: productDetailParams },
    ...deps,
    handler: async ({ ctx, query, params }) => {
      if (!SLUG_RULE.test(params.slug)) throw notFound();
      const found = await getPublicProduct(ctx.db, params.slug, query);
      if (found.kind === 'not-found') throw notFound();
      if (found.kind === 'redirect') {
        // Relative path, one leading slash, slug re-checked against the rule, locale from the constant.
        if (!SLUG_RULE.test(found.slug)) throw notFound();
        const location = `/api/v1/products/${found.slug}${query.locale === 'en' ? '?locale=en' : ''}`;
        return new Response(null, { status: 301, headers: { location } });
      }
      return json(found.product);
    },
  });

  return { productsList, categoriesList, productGet };
}
