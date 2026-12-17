import 'server-only';
import { CONTENT_SLUG_RULE, publicContentQuery, publicPageParams } from '@/contracts/content';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import { getPublicContact, getPublicHome, getPublicNavigation, getPublicPage } from './public';

export interface PublicContentRouteOptions {
  /** Test seam: route deps (clock, logger, db). */
  readonly deps?: RouteDeps;
}

/**
 * Unauthenticated, read-only content routes. Published content only; `az` is canonical, `en`
 * exists only where a translation does. The storefront tags its fetches with CONTENT_TAGS.
 */
export function createPublicContentRoutes(options: PublicContentRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const headers = { 'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' };

  const pageGet = defineRoute({
    route: '/api/v1/content/pages/{slug}',
    auth: 'public',
    input: { query: publicContentQuery, params: publicPageParams },
    ...deps,
    handler: async ({ ctx, query, params }) => {
      if (params.slug.length > 80 || !CONTENT_SLUG_RULE.test(params.slug)) {
        throw new AppError('not-found', 'Not found.');
      }
      return json(await getPublicPage(ctx.db, params.slug, query.locale), { headers });
    },
  });

  const home = defineRoute({
    route: '/api/v1/content/home',
    auth: 'public',
    input: { query: publicContentQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json(await getPublicHome(ctx.db, ctx.now(), query.locale), { headers }),
  });

  const navigation = defineRoute({
    route: '/api/v1/content/navigation',
    auth: 'public',
    input: { query: publicContentQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json(await getPublicNavigation(ctx.db, query.locale), { headers }),
  });

  const contact = defineRoute({
    route: '/api/v1/content/settings/contact',
    auth: 'public',
    input: { query: publicContentQuery },
    ...deps,
    handler: async ({ ctx }) => json(await getPublicContact(ctx.db), { headers }),
  });

  return { pageGet, home, navigation, contact };
}
