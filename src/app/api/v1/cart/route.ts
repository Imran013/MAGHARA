import { createCartRoutes } from '@/server/cart';

export const dynamic = 'force-dynamic';

export const GET = createCartRoutes().cartGet;
