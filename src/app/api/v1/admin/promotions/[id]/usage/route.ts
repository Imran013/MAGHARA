import { createAdminPromotionRoutes } from '@/server/admin-promotions';

export const dynamic = 'force-dynamic';

export const GET = createAdminPromotionRoutes().usage;
