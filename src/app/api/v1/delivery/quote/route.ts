import { createDeliveryRoutes } from '@/server/delivery';

export const dynamic = 'force-dynamic';

export const POST = createDeliveryRoutes().quote;
