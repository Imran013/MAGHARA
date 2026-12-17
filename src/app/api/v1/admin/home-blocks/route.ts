import { createAdminContentRoutes } from '@/server/admin-content';

export const dynamic = 'force-dynamic';

const routes = createAdminContentRoutes();
export const GET = routes.blocksList;
export const POST = routes.blockCreate;
