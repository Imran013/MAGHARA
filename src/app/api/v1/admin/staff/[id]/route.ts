import { createAdminStaffRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminStaffRoutes();

export const GET = routes.staffGet;
export const PATCH = routes.staffPatch;
