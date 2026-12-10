import { createCustomerAuthRoutes } from '@/server/customer-api';

export const dynamic = 'force-dynamic';

export const GET = createCustomerAuthRoutes().me;
