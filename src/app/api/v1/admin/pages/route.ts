import { createAdminContentRoutes } from '@/server/admin-content';

export const dynamic = 'force-dynamic';

const routes = createAdminContentRoutes();
export const GET = routes.pagesList;
export const POST = routes.pageCreate;
