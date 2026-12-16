import { createCartRoutes } from '@/server/cart';

export const dynamic = 'force-dynamic';

const routes = createCartRoutes();

export const PATCH = routes.linePatch;
export const DELETE = routes.lineDelete;
