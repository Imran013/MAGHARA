import { createAdminPackagingRoutes } from '@/lib/packaging';

export const dynamic = 'force-dynamic';

const routes = createAdminPackagingRoutes();

export const GET = routes.packagingGet;
export const PATCH = routes.packagingPatch;
export const DELETE = routes.packagingDelete;
