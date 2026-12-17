import { Forbidden } from '@/components/admin/Forbidden';
import { OrdersList } from '@/components/admin/orders/OrdersList';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Orders (`/admin/siferisler`). Needs orders.read. */
export default async function OrdersPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('orders.read')) return <Forbidden />;
  return <OrdersList />;
}
