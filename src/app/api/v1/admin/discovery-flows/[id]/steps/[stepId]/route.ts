import { createAdminDiscoveryRoutes } from '@/lib/discovery';

const routes = createAdminDiscoveryRoutes();

export const PUT = routes.stepReplace;
export const DELETE = routes.stepDelete;
