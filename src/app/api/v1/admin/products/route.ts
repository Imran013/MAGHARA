import { createAdminCatalogProductRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogProductRoutes();

export const GET = routes.productsList;
export const POST = routes.productCreate;
