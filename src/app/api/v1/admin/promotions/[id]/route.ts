import { createAdminPromotionRoutes } from '@/server/admin-promotions';

export const dynamic = 'force-dynamic';

const routes = createAdminPromotionRoutes();
export const GET = routes.get;
export const PATCH = routes.update;
