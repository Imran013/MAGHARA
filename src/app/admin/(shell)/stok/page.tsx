import { Forbidden } from '@/components/admin/Forbidden';
import { InventoryStub } from '@/components/admin/inventory/InventoryStub';
import { staffPermissions } from '../staff-gate';

export const dynamic = 'force-dynamic';

/** Stock list (`/admin/stok`). Needs inventory.read; the workspace arrives in slice F12. */
export default async function InventoryPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('inventory.read')) return <Forbidden />;
  return <InventoryStub />;
}
