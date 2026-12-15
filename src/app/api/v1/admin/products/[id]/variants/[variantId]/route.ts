import { createAdminCatalogProductRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogProductRoutes();

export const PATCH = routes.variantPatch;
export const DELETE = routes.variantDelete;
