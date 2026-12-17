import { createPublicContentRoutes } from '@/server/content';

export const dynamic = 'force-dynamic';

export const GET = createPublicContentRoutes().navigation;
