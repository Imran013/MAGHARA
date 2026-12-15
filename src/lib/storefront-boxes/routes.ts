import 'server-only';
import { MAX_QUERY_BYTES, MAX_QUERY_PARAMS, SLUG_RULE } from '@/contracts/catalog-public';
import { boxDetailParams, boxDetailQuery, boxListQuery } from '@/contracts/storefront-boxes';
import { notFound } from '@/server/catalog-public/common';
import { decodeSecretKey, getConfig } from '@/server/config';
import { defineRoute, json, type RouteDeps, type RouteGuard } from '@/server/http';
import { AppError } from '@/server/shared';
import { getPublicBox, listPublicBoxes } from './service';

export interface PublicBoxRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

const tooLarge = (code: string, message: string) =>
  new AppError('validation', 'Request validation failed.', [{ pointer: '/query', code, message }]);

/** Same request-shape limits as the public catalog: 64 parameters, 2 KB query string. */
const queryShapeGuard: RouteGuard = ({ request }) => {
  const { search } = new URL(request.url);
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (new TextEncoder().encode(raw).length > MAX_QUERY_BYTES) {
    throw tooLarge('too_big', 'Sorğu sətri çox uzundur.');
  }
  if (raw !== '' && raw.split('&').filter((p) => p !== '').length > MAX_QUERY_PARAMS) {
    throw tooLarge('too_many_params', 'Sorğu parametrlərinin sayı çox böyükdür.');
  }
};

/** Unauthenticated read-only gift box routes (list and detail by slug). */
export function createPublicBoxRoutes(options: PublicBoxRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const boxesList = defineRoute({
    route: '/api/v1/gift-boxes',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: boxListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPublicBoxes(ctx.db, cursorKey(), query)),
  });

  const boxGet = defineRoute({
    route: '/api/v1/gift-boxes/{slug}',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: boxDetailQuery, params: boxDetailParams },
    ...deps,
    handler: async ({ ctx, query, params }) => {
      if (!SLUG_RULE.test(params.slug)) throw notFound();
      const found = await getPublicBox(ctx.db, params.slug, query.locale);
      if (found.kind === 'not-found') throw notFound();
      if (found.kind === 'redirect') {
        if (!SLUG_RULE.test(found.slug)) throw notFound();
        const location = `/api/v1/gift-boxes/${found.slug}${query.locale === 'en' ? '?locale=en' : ''}`;
        return new Response(null, { status: 301, headers: { location } });
      }
      return json(found.box);
    },
  });

  return { boxesList, boxGet };
}
