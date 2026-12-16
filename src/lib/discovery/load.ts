import 'server-only';
import type { PublicDiscovery } from '@/contracts/discovery';
import type { Locale } from '@/contracts/locales';
import { getConfig } from '@/server/config';
import { createPublicDiscoveryRoutes } from '@/server/discovery';

let routes: ReturnType<typeof createPublicDiscoveryRoutes> | undefined;

/** In-process `GET /api/v1/discovery`. `null` = no usable flow or the API failed. */
export async function loadDiscovery(locale: Locale): Promise<PublicDiscovery['flow']> {
  routes ??= createPublicDiscoveryRoutes();
  const origin = new URL(getConfig().APP_ORIGIN);
  const url = new URL(`/api/v1/discovery?locale=${locale}`, origin);
  const handler = routes.flowGet as unknown as (r: Request, c: never) => Promise<Response>;
  const res = await handler(
    new Request(url, { headers: { host: origin.host } }),
    undefined as never,
  );
  if (!res.ok) return null;
  const { flow } = (await res.json()) as PublicDiscovery;
  return flow && flow.steps.length > 0 ? flow : null;
}
