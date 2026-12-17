import { createAdminContentRoutes } from '@/server/admin-content';

export const dynamic = 'force-dynamic';

const routes = createAdminContentRoutes();
export const GET = routes.pageGet;
export const PATCH = routes.pagePatch;
export const DELETE = routes.pageDelete;
