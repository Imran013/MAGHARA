import 'server-only';
import { discoveryQuery, discoveryResultsQuery } from '@/contracts/discovery';
import { queryShapeGuard } from '../catalog-public';
import { decodeSecretKey, getConfig } from '../config';
import { defineRoute, json, type RouteDeps } from '../http';
import { getPublicDiscovery, listDiscoveryResults } from './public';

export interface PublicDiscoveryRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

/** Unauthenticated read-only discovery routes (S3.6). */
export function createPublicDiscoveryRoutes(options: PublicDiscoveryRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const flowGet = defineRoute({
    route: '/api/v1/discovery',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: discoveryQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await getPublicDiscovery(ctx.db, query.locale)),
  });

  const results = defineRoute({
    route: '/api/v1/discovery/results',
    auth: 'public',
    guards: [queryShapeGuard],
    input: { query: discoveryResultsQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listDiscoveryResults(ctx.db, cursorKey(), query)),
  });

  return { flowGet, results };
}
