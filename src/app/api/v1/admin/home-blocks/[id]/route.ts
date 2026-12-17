import { createAdminContentRoutes } from '@/server/admin-content';

export const dynamic = 'force-dynamic';

const routes = createAdminContentRoutes();
export const GET = routes.blockGet;
export const PATCH = routes.blockPatch;
export const DELETE = routes.blockDelete;
