import { createAdminMediaRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminMediaRoutes();

export const POST = routes.mediaUpload;
