import { Forbidden } from '@/components/admin/Forbidden';
import { CatalogStub } from '@/components/admin/catalog/CatalogStub';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** New product (`/admin/mehsullar/yeni`). Form arrives in slice F8; needs catalog.write. */
export default async function NewProductPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.write')) return <Forbidden />;
  return <CatalogStub area="products" />;
}
