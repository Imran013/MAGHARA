import { createAdminPaymentRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

export const POST = createAdminPaymentRoutes().reconcile;
