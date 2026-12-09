import { resolveRequestId } from '@/server/http';

export const dynamic = 'force-dynamic';

/** Liveness: process is up. No DB, no config, no auth. */
export function GET(request: Request): Response {
  const requestId = resolveRequestId(request.headers);
  return new Response(JSON.stringify({ status: 'ok' }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-request-id': requestId,
    },
  });
}
