import { createAdminGiftBoxRoutes } from '@/lib/giftboxes';

export const dynamic = 'force-dynamic';

const routes = createAdminGiftBoxRoutes();

export const GET = routes.giftBoxesList;
export const POST = routes.giftBoxCreate;
