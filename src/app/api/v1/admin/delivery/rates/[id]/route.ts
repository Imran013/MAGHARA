import { createAdminDeliveryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminDeliveryRoutes();

export const GET = routes.rateGet;
export const PATCH = routes.ratePatch;
export const DELETE = routes.rateDelete;
