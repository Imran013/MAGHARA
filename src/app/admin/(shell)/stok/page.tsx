import { Forbidden } from '@/components/admin/Forbidden';
import { InventoryWorkspace } from '@/components/admin/inventory/InventoryWorkspace';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Stock list (`/admin/stok`). Needs inventory.read; adjusting needs inventory.adjust. */
export default async function InventoryPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('inventory.read')) return <Forbidden />;
  return <InventoryWorkspace canAdjust={permissions.has('inventory.adjust')} />;
}
