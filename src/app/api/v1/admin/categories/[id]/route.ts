import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogTaxonomyRoutes();

export const GET = routes.categoryGet;
export const PATCH = routes.categoryPatch;
export const DELETE = routes.categoryDelete;
