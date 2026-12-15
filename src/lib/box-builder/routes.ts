import 'server-only';
import { packagingQuery, validateBody } from '@/contracts/box-builder';
import { defineRoute, json, type RouteDeps, type RouteGuard } from '@/server/http';
import { createMemoryLimiter, type MemoryLimiter } from './rate-limit';
import { listBuilderPackaging, validateBox } from './service';

export interface BoxBuilderRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: replaces the 60/min per IP limiter. */
  readonly limiter?: MemoryLimiter;
}

export const VALIDATE_LIMIT = 60;
export const VALIDATE_WINDOW_MS = 60_000;

/** Unauthenticated, stateless box builder routes: packaging list and validate/price. */
export function createBoxBuilderRoutes(options: BoxBuilderRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const limiter = options.limiter ?? createMemoryLimiter(VALIDATE_LIMIT, VALIDATE_WINDOW_MS);

  // After CSRF, before the body is read: a flood costs one map lookup, not a parse or a query.
  const rateGuard: RouteGuard = ({ ctx, clientIp }) => {
    limiter.hit(`box-validate:${clientIp ?? 'unknown'}`, ctx.now());
  };

  const packaging = defineRoute({
    route: '/api/v1/box-builder/packaging',
    auth: 'public',
    input: { query: packagingQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listBuilderPackaging(ctx.db, query.locale)),
  });

  const validate = defineRoute({
    route: '/api/v1/box-builder/validate',
    auth: 'public',
    guards: [rateGuard],
    input: { body: validateBody },
    ...deps,
    handler: async ({ ctx, body }) => json(await validateBox(ctx.db, body)),
  });

  return { packaging, validate };
}
