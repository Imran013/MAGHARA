import { createCartRoutes } from '@/server/cart';

export const dynamic = 'force-dynamic';

export const POST = createCartRoutes().lineCreate;
