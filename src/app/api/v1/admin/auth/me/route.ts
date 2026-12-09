import { createAdminAuthRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

export const GET = createAdminAuthRoutes().me;
