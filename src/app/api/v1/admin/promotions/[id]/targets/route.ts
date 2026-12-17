import { createAdminPromotionRoutes } from '@/server/admin-promotions';

export const dynamic = 'force-dynamic';

export const PUT = createAdminPromotionRoutes().targets;
