import { createAdminCatalogAttributeRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogAttributeRoutes();

export const GET = routes.attributesList;
export const POST = routes.attributeCreate;
