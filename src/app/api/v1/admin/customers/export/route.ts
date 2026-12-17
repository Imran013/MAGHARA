import { createAdminCustomerRoutes } from '@/server/admin-customers';

export const dynamic = 'force-dynamic';

export const GET = createAdminCustomerRoutes().export;
