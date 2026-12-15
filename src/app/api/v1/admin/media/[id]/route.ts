import { createAdminMediaRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminMediaRoutes();

export const GET = routes.mediaGet;
export const PATCH = routes.mediaPatch;
export const DELETE = routes.mediaDelete;
