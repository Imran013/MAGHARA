import { createPaymentRoutes } from '@/server/payments';

export const dynamic = 'force-dynamic';

const routes = createPaymentRoutes();

export const GET = routes.sandboxView;
export const POST = routes.sandboxDecide;
