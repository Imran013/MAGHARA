import { Forbidden } from '@/components/admin/Forbidden';
import { CatalogStub } from '@/components/admin/catalog/CatalogStub';
import { staffPermissions } from '../../staff-gate';

export const dynamic = 'force-dynamic';

/** Product editor (`/admin/mehsullar/{id}`). Editor arrives in slice F8; needs catalog.read. */
export default async function ProductEditorPage() {
  const permissions = await staffPermissions();
  if (!permissions.has('catalog.read')) return <Forbidden />;
  return <CatalogStub area="products" />;
}
