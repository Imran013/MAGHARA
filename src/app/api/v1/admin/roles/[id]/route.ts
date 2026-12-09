import { createAdminStaffRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminStaffRoutes();

export const GET = routes.roleGet;
export const PATCH = routes.rolePatch;
export const DELETE = routes.roleDelete;
