import { createAdminCatalogAttributeRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogAttributeRoutes();

export const POST = routes.optionCreate;
