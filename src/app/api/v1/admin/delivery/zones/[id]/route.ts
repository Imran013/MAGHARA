import { createAdminDeliveryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminDeliveryRoutes();

export const GET = routes.zoneGet;
export const PATCH = routes.zonePatch;
export const DELETE = routes.zoneDelete;
