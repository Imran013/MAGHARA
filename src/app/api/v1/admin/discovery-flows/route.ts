import { createAdminDiscoveryRoutes } from '@/lib/discovery';

const routes = createAdminDiscoveryRoutes();

export const GET = routes.flowsList;
export const POST = routes.flowCreate;
