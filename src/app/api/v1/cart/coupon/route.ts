import { createCartRoutes } from '@/server/cart';

export const dynamic = 'force-dynamic';

const routes = createCartRoutes();
export const PUT = routes.couponPut;
export const DELETE = routes.couponDelete;
