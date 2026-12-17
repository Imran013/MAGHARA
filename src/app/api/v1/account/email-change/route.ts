import { createAccountRoutes } from '@/server/customer-api';

export const dynamic = 'force-dynamic';

export const POST = createAccountRoutes().emailChange;
