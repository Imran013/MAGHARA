import { createAdminGiftBoxRoutes } from '@/lib/giftboxes';

export const dynamic = 'force-dynamic';

const routes = createAdminGiftBoxRoutes();

export const POST = routes.giftBoxUnpublish;
