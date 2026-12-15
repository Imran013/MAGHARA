import { getConfig, isDevSurfaceEnabled } from '@/server/config';
import { readMediaFile } from '../media-file';

export const dynamic = 'force-dynamic';

const NOT_FOUND = () => new Response(null, { status: 404 });

/** Dev/test-only media serving (ADR-009, plan D10); production serves `/media/*` from Caddy. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const config = getConfig();
  if (!isDevSurfaceEnabled(config)) return NOT_FOUND();
  const { path } = await context.params;
  const file = await readMediaFile(config.MEDIA_ROOT, path);
  if (!file) return NOT_FOUND();
  return new Response(file.data as BodyInit, {
    headers: {
      'content-type': file.contentType,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=60',
    },
  });
}
