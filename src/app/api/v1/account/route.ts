import { createAccountRoutes } from '@/server/customer-api';

export const dynamic = 'force-dynamic';

const routes = createAccountRoutes();

export const GET = routes.profile;
export const PATCH = routes.profileUpdate;
