import { createAdminOrderRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

export const POST = createAdminOrderRoutes().shipmentTransition;
