import { getConfig } from '@/server/config';
import { getDb } from '@/server/context';
import { createSitemapRoutes } from '@/server/seo';

export const dynamic = 'force-dynamic';

export const GET = createSitemapRoutes({ origin: () => getConfig().APP_ORIGIN, db: getDb }).index;
