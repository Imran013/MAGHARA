import { createAdminCatalogProductRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogProductRoutes();

export const GET = routes.productGet;
export const PATCH = routes.productPatch;
export const DELETE = routes.productDelete;
