import { createAdminDeliveryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminDeliveryRoutes();

export const GET = routes.pickupPointGet;
export const PATCH = routes.pickupPointPatch;
export const DELETE = routes.pickupPointDelete;
