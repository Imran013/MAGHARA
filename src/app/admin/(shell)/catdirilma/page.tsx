import { DeliveryWorkspace } from '@/components/admin/delivery/DeliveryWorkspace';
import { Forbidden } from '@/components/admin/Forbidden';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Delivery configuration (`/admin/catdirilma`). Needs delivery.read; editing needs delivery.write. */
export default async function DeliveryPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('delivery.read')) return <Forbidden />;
  return <DeliveryWorkspace canWrite={permissions.has('delivery.write')} />;
}
