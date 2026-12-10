import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogTaxonomyRoutes();

export const GET = routes.brandGet;
export const PATCH = routes.brandPatch;
export const DELETE = routes.brandDelete;
