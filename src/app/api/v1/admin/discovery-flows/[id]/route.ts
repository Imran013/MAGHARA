import { createAdminDiscoveryRoutes } from '@/lib/discovery';

const routes = createAdminDiscoveryRoutes();

export const GET = routes.flowGet;
export const PATCH = routes.flowPatch;
export const DELETE = routes.flowDelete;
