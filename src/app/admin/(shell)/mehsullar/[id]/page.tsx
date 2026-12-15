import { Forbidden } from '@/components/admin/Forbidden';
import { ProductEditor } from '@/components/admin/catalog/ProductEditor';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** Product editor (`/admin/mehsullar/{id}`). Needs catalog.read; editing needs catalog.write. */
export default async function ProductEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  const { id } = await params;
  return (
    <ProductEditor
      id={id}
      canWrite={permissions.has('catalog.write')}
      canReadInventory={permissions.has('inventory.read')}
      canAdjust={permissions.has('inventory.adjust')}
      canPublish={permissions.has('catalog.publish')}
    />
  );
}
