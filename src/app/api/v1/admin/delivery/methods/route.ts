import { createAdminDeliveryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminDeliveryRoutes();

export const GET = routes.methodList;
export const POST = routes.methodCreate;
