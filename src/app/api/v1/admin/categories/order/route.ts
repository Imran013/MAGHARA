import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogTaxonomyRoutes();

export const PUT = routes.categoriesOrder;
