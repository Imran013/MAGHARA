import { createAdminCatalogAttributeRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogAttributeRoutes();

export const PATCH = routes.optionPatch;
export const DELETE = routes.optionDelete;
