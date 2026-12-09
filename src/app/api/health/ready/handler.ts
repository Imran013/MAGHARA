import type { RouteDeps } from '@/server/http';
import { defineRoute, json, problemResponse } from '@/server/http';
import { getConfig } from '@/server/config';

type Check = () => Promise<
  { ready: true } | { ready: false; reason: 'database_unreachable' | 'migrations_behind' }
>;

/**
 * Readiness: 200 when the database answers and migrations are at head, else 503 problem+json
 * with `Retry-After`. The reason goes to the log only; the public body stays generic.
 */
export function createReadyHandler(check: Check, deps?: RouteDeps) {
  return defineRoute({
    route: '/api/health/ready',
    auth: 'public',
    // The check owns its database access: an unreachable DB must answer 503, not fail ctx setup.
    db: false,
    ...(deps ? { deps } : {}),
    handler: async ({ ctx, request }) => {
      let result: Awaited<ReturnType<Check>>;
      try {
        result = await check();
      } catch {
        result = { ready: false, reason: 'database_unreachable' };
      }
      if (result.ready) {
        return json({ status: 'ready' }, { headers: { 'cache-control': 'no-store' } });
      }
      ctx.logger.warn({ reason: result.reason }, 'readiness check failed');
      return problemResponse({
        origin: deps?.origin ?? getConfig().APP_ORIGIN,
        slug: 'service-unavailable',
        detail: 'The service is not ready to accept traffic.',
        instance: new URL(request.url).pathname,
        requestId: ctx.requestId,
      });
    },
  });
}
