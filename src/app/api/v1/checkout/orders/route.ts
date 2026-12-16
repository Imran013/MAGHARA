import { createCheckoutRoutes } from '@/server/checkout';

export const dynamic = 'force-dynamic';

export const POST = createCheckoutRoutes().orderCreate;
