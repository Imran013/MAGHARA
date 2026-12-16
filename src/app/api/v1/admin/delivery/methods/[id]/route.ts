import { createAdminDeliveryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminDeliveryRoutes();

export const GET = routes.methodGet;
export const PATCH = routes.methodPatch;
export const DELETE = routes.methodDelete;
