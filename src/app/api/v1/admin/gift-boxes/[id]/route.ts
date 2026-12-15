import { createAdminGiftBoxRoutes } from '@/lib/giftboxes';

export const dynamic = 'force-dynamic';

const routes = createAdminGiftBoxRoutes();

export const GET = routes.giftBoxGet;
export const PATCH = routes.giftBoxPatch;
export const DELETE = routes.giftBoxDelete;
