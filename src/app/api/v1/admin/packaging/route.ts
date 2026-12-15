import { createAdminPackagingRoutes } from '@/lib/packaging';

export const dynamic = 'force-dynamic';

const routes = createAdminPackagingRoutes();

export const GET = routes.packagingList;
export const POST = routes.packagingCreate;
