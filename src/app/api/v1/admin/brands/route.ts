import { createAdminCatalogTaxonomyRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogTaxonomyRoutes();

export const GET = routes.brandsList;
export const POST = routes.brandCreate;
