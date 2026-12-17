import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { getConfig } from '@/server/config';
import { buildRobots } from '@/server/seo';

export const dynamic = 'force-dynamic';

/** The Host header only selects admin vs storefront rules; it is never echoed into the output. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const cfg = getConfig();
  const host = (await headers()).get('host')?.toLowerCase();
  const admin = host !== undefined && host === new URL(cfg.ADMIN_ORIGIN).host.toLowerCase();
  return buildRobots({ origin: cfg.APP_ORIGIN, admin });
}
