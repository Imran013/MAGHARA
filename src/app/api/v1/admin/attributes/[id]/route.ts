import { createAdminCatalogAttributeRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminCatalogAttributeRoutes();

export const GET = routes.attributeGet;
export const PATCH = routes.attributePatch;
export const DELETE = routes.attributeDelete;
