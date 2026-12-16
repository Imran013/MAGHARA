import { createAccountRoutes } from '@/server/customer-api';

export const dynamic = 'force-dynamic';

const routes = createAccountRoutes();

export const PATCH = routes.addressUpdate;
export const DELETE = routes.addressDelete;
