import { createAdminPromotionRoutes } from '@/server/admin-promotions';

export const dynamic = 'force-dynamic';

export const POST = createAdminPromotionRoutes().couponDisable;
