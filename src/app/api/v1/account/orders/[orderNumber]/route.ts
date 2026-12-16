import { createOrderRoutes } from '@/server/orders';

export const dynamic = 'force-dynamic';

export const GET = createOrderRoutes().accountDetail;
