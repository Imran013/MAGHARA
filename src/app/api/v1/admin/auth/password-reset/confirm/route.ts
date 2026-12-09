import { createAdminAuthRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

export const POST = createAdminAuthRoutes().passwordResetConfirm;
