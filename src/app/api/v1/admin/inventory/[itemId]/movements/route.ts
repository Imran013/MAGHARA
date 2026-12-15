import { createAdminInventoryRoutes } from '@/server/admin-api';

export const dynamic = 'force-dynamic';

const routes = createAdminInventoryRoutes();

export const GET = routes.inventoryMovements;
