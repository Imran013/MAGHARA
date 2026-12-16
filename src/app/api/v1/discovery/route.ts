import { createPublicDiscoveryRoutes } from '@/server/discovery';

export const dynamic = 'force-dynamic';

export const GET = createPublicDiscoveryRoutes().flowGet;
