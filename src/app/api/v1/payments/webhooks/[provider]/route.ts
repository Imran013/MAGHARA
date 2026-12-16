import { createPaymentRoutes } from '@/server/payments';

export const dynamic = 'force-dynamic';

export const POST = createPaymentRoutes().webhook;
